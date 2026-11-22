import json
import subprocess
import uuid
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal, ROUND_HALF_UP
from urllib.request import Request, urlopen
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from .models import CartItem, Listing, Notification, Order, OrderLine, Rate


class BusinessError(Exception):
    pass


def current_rate():
    live = Rate.objects.filter(is_demo=False).order_by('-source_time', '-pk').first()
    return live or Rate.objects.filter(is_demo=True).order_by('-source_time', '-pk').first()


def rate_is_fresh(rate):
    if not rate:
        return False
    if rate.is_demo:
        return settings.DEMO_MODE
    age = (timezone.now() - rate.source_time).total_seconds()
    return -300 <= age <= settings.RATE_MAX_AGE_SECONDS


def price_for(listing, rate):
    # NerkhAra quotes 999 silver; weight is stored as integer milligrams.
    amount = Decimal(rate.rial_per_gram) * Decimal(listing.weight_mg) / 1000 * Decimal(listing.purity) / 999
    return int(amount.quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def fetch_rate():
    url = 'https://nerkhara.com/api/v1/latest/silver-999.json'
    try:
        request = Request(url, headers={'User-Agent': 'SilverMarket/2.0', 'Accept': 'application/json'})
        with urlopen(request, timeout=12) as response:
            payload = json.load(response, parse_float=Decimal)
    except Exception:
        result = subprocess.run(['curl', '-fsS', '--max-time', '15', url], capture_output=True, text=True, timeout=20)
        if result.returncode:
            raise BusinessError('دریافت نرخ از نرخ‌آرا موفق نبود.')
        payload = json.loads(result.stdout, parse_float=Decimal)
    item = payload['item']
    if item.get('id') != 'silver-999' or item.get('unit') != 'IRT' or item.get('stale') is not False:
        raise BusinessError('نرخ معتبر و تازه از منبع دریافت نشد.')
    price = Decimal(str(item['price']))
    if not price.is_finite() or price <= 0:
        raise BusinessError('مبلغ نرخ معتبر نیست.')
    stamp = datetime.fromisoformat(item['updated_utc'].replace('Z', '+00:00'))
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=dt_timezone.utc)
    age = (timezone.now() - stamp).total_seconds()
    if age < -300 or age > settings.RATE_MAX_AGE_SECONDS:
        raise BusinessError('زمان نرخ دریافتی خارج از محدودهٔ تازگی است.')
    rate, _ = Rate.objects.get_or_create(source_time=stamp, is_demo=False, defaults={
        'rial_per_gram': int((price * 10).quantize(Decimal('1'), rounding=ROUND_HALF_UP)),
        'change_pct': item.get('change_pct'),
    })
    return rate


def expire_orders():
    with transaction.atomic():
        ids = list(Order.objects.filter(status='pending', expires_at__lte=timezone.now()).values_list('pk', flat=True))
        if ids:
            Listing.objects.filter(state='reserved', reserved_order_id__in=ids).update(state='available', reserved_order=None)
            Order.objects.filter(pk__in=ids, status='pending').update(status='expired')


def create_checkout(buyer, address, key, expected_total, expected_rate, expected_ids=None):
    expire_orders()
    with transaction.atomic():
        existing = Order.objects.filter(buyer=buyer, key=key).first()
        if existing:
            return existing
        rate = current_rate()
        if not rate_is_fresh(rate):
            raise BusinessError('نرخ تازه در دسترس نیست. پس از به‌روزرسانی دوباره تلاش کنید.')
        items = list(CartItem.objects.filter(buyer=buyer).select_related('listing__seller').order_by('pk'))
        if not items:
            raise BusinessError('سبد خرید خالی است.')
        if expected_ids is not None and sorted(expected_ids) != sorted(item.listing_id for item in items):
            raise BusinessError('محموله‌های سبد تغییر کرده‌اند. انتخاب‌ها را دوباره بررسی کنید.')
        for item in items:
            if item.listing.state != 'available' or item.listing.seller_id == buyer.pk:
                raise BusinessError('یکی از محموله‌ها دیگر قابل خرید نیست. سبد را بازبینی کنید.')
        total = sum(price_for(item.listing, rate) for item in items)
        if total != expected_total or rate.pk != expected_rate:
            raise BusinessError('نرخ یا مبلغ سبد تغییر کرده است. مبلغ جدید را بررسی و دوباره تأیید کنید.')
        order = Order.objects.create(buyer=buyer, key=key, total_rials=total, rate=rate, expires_at=timezone.now() + timedelta(seconds=settings.QUOTE_SECONDS), demo_payment=settings.DEMO_MODE, **address)
        for item in items:
            listing = item.listing
            changed = Listing.objects.filter(pk=listing.pk, state='available').update(state='reserved', reserved_order=order)
            if changed != 1:
                raise BusinessError('این محموله هم‌زمان توسط خریدار دیگری رزرو شد.')
            OrderLine.objects.create(order=order, listing=listing, seller=listing.seller, kind=listing.kind, weight_mg=listing.weight_mg, purity=listing.purity, amount_rials=price_for(listing, rate), seller_name=listing.seller.store_name, seller_phone=listing.seller.phone)
        return order


def complete_demo_payment(buyer, order_id, action):
    if not settings.DEMO_MODE:
        raise BusinessError('درگاه واقعی هنوز پیکربندی نشده است.')
    expire_orders()
    with transaction.atomic():
        order = Order.objects.select_for_update().get(pk=order_id, buyer=buyer)
        if order.status == 'paid':
            return order
        if order.status != 'pending':
            raise BusinessError('این درخواست پرداخت دیگر فعال نیست.')
        if action == 'cancel':
            Listing.objects.filter(reserved_order=order, state='reserved').update(state='available', reserved_order=None)
            order.status = 'cancelled'
            order.save(update_fields=['status'])
            return order
        lines = list(order.lines.select_related('seller'))
        for line in lines:
            changed = Listing.objects.filter(pk=line.listing_id, state='reserved', reserved_order=order).update(state='sold', reserved_order=None)
            if changed != 1:
                raise BusinessError('وضعیت محموله برای تأیید پرداخت معتبر نیست.')
        order.status = 'paid'
        order.paid_at = timezone.now()
        order.payment_reference = 'DEMO-' + uuid.uuid4().hex[:12].upper()
        order.save(update_fields=['status', 'paid_at', 'payment_reference'])
        CartItem.objects.filter(buyer=buyer, listing_id__in=[line.listing_id for line in lines]).delete()
        sellers = {line.seller_id: line.seller for line in lines}
        for seller in sellers.values():
            Notification.objects.create(user=seller, order=order, title='فروش جدید در فروشگاه شما', message=f'سفارش آزمایشی {order.pk} تأیید شد. اطلاعات گیرنده در بخش فروش و ارسال قرار دارد.')
        Notification.objects.create(user=buyer, order=order, title='سفارش شما آمادهٔ ارسال است', message=f'سفارش آزمایشی {order.pk} ثبت شد. شمارهٔ تماس فروشندگان در جزئیات سفارش در دسترس است.')
        return order
