import json
import re
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from functools import wraps
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from .models import AuthAttempt, CartItem, Listing, Notification, Order, OrderLine, Profile, Rate
from .services import BusinessError, complete_demo_payment, create_checkout, current_rate, expire_orders, price_for, rate_is_fresh


def api(methods=('GET',), role=None, authenticated=False):
    def decorate(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            if request.method not in methods:
                return JsonResponse({'error': 'روش درخواست مجاز نیست.'}, status=405)
            if authenticated or role:
                if not request.user.is_authenticated:
                    return JsonResponse({'error': 'ابتدا وارد حساب شوید.'}, status=401)
                try:
                    request.profile = request.user.profile
                except Profile.DoesNotExist:
                    return JsonResponse({'error': 'پروفایل این حساب تکمیل نشده است.'}, status=403)
                if role and request.profile.role != role:
                    return JsonResponse({'error': 'این بخش برای نقش حساب شما در دسترس نیست.'}, status=403)
            if request.method != 'GET':
                try:
                    request.data = json.loads(request.body or '{}')
                    if not isinstance(request.data, dict):
                        raise ValueError()
                except (ValueError, UnicodeDecodeError):
                    return JsonResponse({'error': 'بدنهٔ درخواست معتبر نیست.'}, status=400)
            try:
                return view(request, *args, **kwargs)
            except BusinessError as error:
                return JsonResponse({'error': str(error)}, status=409)
            except ValidationError as error:
                return JsonResponse({'error': ' '.join(error.messages)}, status=400)
            except (Listing.DoesNotExist, Order.DoesNotExist, CartItem.DoesNotExist, OrderLine.DoesNotExist):
                return JsonResponse({'error': 'مورد درخواستی پیدا نشد.'}, status=404)
            except IntegrityError:
                return JsonResponse({'error': 'این درخواست قبلاً ثبت شده است. صفحه را به‌روز کنید.'}, status=409)
            except OperationalError:
                return JsonResponse({'error': 'سامانه مشغول است. چند لحظه بعد دوباره تلاش کنید.'}, status=503)
        return wrapped
    return decorate


def digits(value):
    return str(value).translate(str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'))


def text_field(data, name, label, minimum=1, maximum=120):
    value = str(data.get(name, '')).strip()
    if not minimum <= len(value) <= maximum:
        raise ValidationError(f'{label} را به‌درستی وارد کنید.')
    return value


def mobile(data):
    value = digits(data.get('phone', '')).replace(' ', '')
    if not re.fullmatch(r'09[0-9]{9}', value):
        raise ValidationError('شمارهٔ همراه باید ۱۱ رقم باشد و با ۰۹ شروع شود.')
    return value


def profile_json(profile):
    return {'id': profile.pk, 'role': profile.role, 'name': profile.name, 'phone': profile.phone, 'email': profile.email, 'store_name': profile.store_name, 'city': profile.city, 'iban_masked': profile.iban[:4] + ' •••• ' + profile.iban[-4:] if profile.iban else ''}


def rate_json(rate):
    if not rate:
        return {'available': False, 'fresh': False}
    return {'id': rate.pk, 'available': True, 'fresh': rate_is_fresh(rate), 'rial_per_gram': rate.rial_per_gram, 'updated_at': rate.source_time.isoformat(), 'source': 'دادهٔ نمایشی' if rate.is_demo else 'نرخ‌آرا', 'is_demo': rate.is_demo, 'change_pct': float(rate.change_pct or 0)}


def listing_json(listing, rate):
    return {'id': listing.pk, 'kind': listing.kind, 'weight': str(Decimal(listing.weight_mg) / 1000), 'purity': listing.purity, 'city': listing.city, 'description': listing.description, 'state': listing.state, 'seller': {'id': listing.seller_id, 'name': listing.seller.store_name, 'city': listing.seller.city}, 'price_rials': price_for(listing, rate) if rate else None, 'created_at': listing.created_at.isoformat()}


def order_json(order, seller=None):
    lines = list(order.lines.all())
    if seller:
        lines = [line for line in lines if line.seller_id == seller.pk]
    paid = order.status == 'paid'
    result = {'id': order.pk, 'number': f'NG-{order.pk:06d}', 'status': order.status, 'created_at': order.created_at.isoformat(), 'expires_at': order.expires_at.isoformat(), 'paid_at': order.paid_at.isoformat() if order.paid_at else None, 'total_rials': sum(line.amount_rials for line in lines) if seller else order.total_rials, 'demo': order.demo_payment, 'reference': order.payment_reference, 'rate_rials': order.rate.rial_per_gram, 'lines': [{'id': line.pk, 'listing_id': line.listing_id, 'kind': line.kind, 'weight': str(Decimal(line.weight_mg) / 1000), 'purity': line.purity, 'price_rials': line.amount_rials, 'seller_name': line.seller_name, 'seller_phone': line.seller_phone if paid else '', 'tracking_code': line.tracking_code, 'shipped_at': line.shipped_at.isoformat() if line.shipped_at else None} for line in lines]}
    if not seller or paid:
        result['delivery'] = {'recipient': order.recipient, 'phone': order.phone, 'city': order.city, 'address': order.address, 'postal_code': order.postal_code}
    if seller and paid:
        result['buyer_name'] = order.buyer.name
    return result


@ensure_csrf_cookie
def index(request):
    return render(request, 'index.html')


@api()
def health(request):
    Profile.objects.exists()
    return JsonResponse({'status': 'ok'})


@ensure_csrf_cookie
@api()
def session(request):
    profile = Profile.objects.filter(user=request.user).first() if request.user.is_authenticated else None
    return JsonResponse({'user': profile_json(profile) if profile else None, 'demo_mode': settings.DEMO_MODE})


def limit_auth(request, role, phone):
    key = f'{request.META.get("REMOTE_ADDR", "")}|{role}|{phone}'
    since = timezone.now() - timedelta(minutes=15)
    if AuthAttempt.objects.filter(key=key, created_at__gt=since).count() >= 12:
        raise BusinessError('تلاش‌های ورود زیاد است. ۱۵ دقیقه بعد دوباره امتحان کنید.')
    AuthAttempt.objects.create(key=key)
    return key


@api(('POST',))
def register(request):
    data = request.data
    role = data.get('role')
    if role not in ('buyer', 'seller'):
        raise ValidationError('نوع حساب را انتخاب کنید.')
    phone = mobile(data)
    limit_auth(request, role, phone)
    name = text_field(data, 'name', 'نام و نام خانوادگی', 3)
    email = text_field(data, 'email', 'ایمیل', 3, 254)
    validate_email(email)
    password = str(data.get('password', ''))
    if len(password) > 128:
        raise ValidationError('رمز عبور بیش از حد طولانی است.')
    validate_password(password)
    extra = {}
    if role == 'seller':
        iban = digits(data.get('iban', '')).replace(' ', '').upper()
        if not re.fullmatch(r'IR[0-9]{24}', iban):
            raise ValidationError('شمارهٔ شبا باید IR و ۲۴ رقم باشد.')
        check = ''.join(str(ord(c) - 55) if c.isalpha() else c for c in iban[4:] + iban[:4])
        if int(check) % 97 != 1:
            raise ValidationError('رقم کنترلی شمارهٔ شبا صحیح نیست.')
        account = digits(text_field(data, 'account_number', 'شمارهٔ حساب', 5, 30))
        if not re.fullmatch(r'[0-9-]+', account):
            raise ValidationError('شمارهٔ حساب باید شامل رقم باشد.')
        extra = {'store_name': text_field(data, 'store_name', 'نام فروشگاه', 2), 'city': text_field(data, 'city', 'شهر', 2, 80), 'iban': iban, 'account_number': account}
    username = f'{role}:{phone}'
    if User.objects.filter(username=username).exists():
        raise ValidationError('این شماره برای این نوع حساب ثبت شده است. وارد شوید.')
    with transaction.atomic():
        user = User.objects.create_user(username=username, password=password, email=email)
        profile = Profile.objects.create(user=user, role=role, name=name, phone=phone, email=email, **extra)
    login(request, user)
    return JsonResponse({'user': profile_json(profile)}, status=201)


@api(('POST',))
def signin(request):
    role = request.data.get('role')
    if role not in ('buyer', 'seller'):
        raise ValidationError('نوع حساب معتبر نیست.')
    phone = mobile(request.data)
    key = limit_auth(request, role, phone)
    user = authenticate(request, username=f'{role}:{phone}', password=str(request.data.get('password', '')))
    if not user:
        return JsonResponse({'error': 'شمارهٔ همراه یا رمز عبور صحیح نیست.'}, status=400)
    login(request, user)
    AuthAttempt.objects.filter(key=key).delete()
    return JsonResponse({'user': profile_json(user.profile)})


@api(('POST',), authenticated=True)
def signout(request):
    logout(request)
    return JsonResponse({'ok': True})


@api()
def market_data(request):
    rate = current_rate()
    days = {'day': 1, 'week': 7, 'month': 30}.get(request.GET.get('period'), 7)
    history = list(Rate.objects.filter(is_demo=rate.is_demo if rate else False, source_time__gte=timezone.now() - timedelta(days=days)).order_by('source_time').values('source_time', 'rial_per_gram'))
    return JsonResponse({'rate': rate_json(rate), 'history': [{'time': point['source_time'].isoformat(), 'value': point['rial_per_gram']} for point in history]})


@api(('GET', 'POST'))
def products(request):
    expire_orders()
    if request.method == 'POST':
        if not request.user.is_authenticated or request.user.profile.role != 'seller':
            return JsonResponse({'error': 'برای ثبت محموله با حساب فروشنده وارد شوید.'}, status=403)
        data = request.data
        if data.get('kind') not in ('grain', 'melted'):
            raise ValidationError('نوع نقره فقط ساچمه یا آب‌شده است.')
        try:
            weight = Decimal(digits(data.get('weight', '')))
            purity_value = Decimal(digits(data.get('purity', '999')))
            if not weight.is_finite() or not purity_value.is_finite():
                raise ValueError()
            if weight * 1000 != (weight * 1000).to_integral_value() or purity_value != purity_value.to_integral_value():
                raise ValueError()
            purity = int(purity_value)
            if not Decimal('0.001') <= weight <= 100000 or not 1 <= purity <= 1000:
                raise ValueError()
        except (InvalidOperation, ValueError, TypeError):
            raise ValidationError('وزن باید مثبت با حداکثر سه رقم اعشار و عیار بین ۱ تا ۱۰۰۰ باشد.')
        listing = Listing.objects.create(seller=request.user.profile, kind=data['kind'], weight_mg=int(weight * 1000), purity=purity, city=text_field(data, 'city', 'شهر', 2, 80), description=str(data.get('description', '')).strip()[:1500])
        return JsonResponse({'listing': listing_json(listing, current_rate())}, status=201)
    listings = Listing.objects.filter(state='available').select_related('seller').order_by('-pk')
    if request.GET.get('kind') in ('grain', 'melted'):
        listings = listings.filter(kind=request.GET['kind'])
    query = request.GET.get('q', '').strip()[:80]
    if query:
        from django.db.models import Q
        listings = listings.filter(Q(city__icontains=query) | Q(seller__store_name__icontains=query))
    rate = current_rate()
    values = [listing_json(listing, rate) for listing in listings[:200]]
    if request.GET.get('sort') == 'price':
        values.sort(key=lambda item: item['price_rials'] or 0)
    if request.GET.get('sort') == 'weight':
        values.sort(key=lambda item: Decimal(item['weight']))
    return JsonResponse({'listings': values, 'rate': rate_json(rate)})


@api(('GET', 'DELETE'))
def product_detail(request, pk):
    listing = Listing.objects.select_related('seller').get(pk=pk)
    if request.method == 'DELETE':
        if not request.user.is_authenticated or listing.seller.user_id != request.user.pk:
            return JsonResponse({'error': 'امکان حذف این محموله را ندارید.'}, status=403)
        changed = Listing.objects.filter(pk=pk, state='available').update(state='withdrawn')
        if not changed:
            raise BusinessError('محمولهٔ رزروشده یا فروخته‌شده قابل حذف نیست.')
        return JsonResponse({'ok': True})
    return JsonResponse({'listing': listing_json(listing, current_rate())})


@api(authenticated=True, role='buyer')
def cart(request):
    expire_orders()
    rate = current_rate()
    items = list(CartItem.objects.filter(buyer=request.profile).select_related('listing__seller').order_by('pk'))
    return JsonResponse({'items': [listing_json(item.listing, rate) for item in items], 'total_rials': sum(price_for(item.listing, rate) for item in items) if rate else None, 'rate': rate_json(rate)})


@api(('POST', 'DELETE'), role='buyer')
def cart_item(request, pk):
    if request.method == 'DELETE':
        CartItem.objects.filter(buyer=request.profile, listing_id=pk).delete()
    else:
        expire_orders()
        listing = Listing.objects.get(pk=pk, state='available')
        CartItem.objects.get_or_create(buyer=request.profile, listing=listing)
    return JsonResponse({'ok': True, 'count': CartItem.objects.filter(buyer=request.profile).count()})


@api(('POST',), role='buyer')
def checkout(request):
    data = request.data
    key = text_field(data, 'key', 'شناسهٔ درخواست', 16, 64)
    phone = mobile(data)
    postal = digits(data.get('postal_code', '')).replace(' ', '')
    if not re.fullmatch(r'[0-9]{10}', postal):
        raise ValidationError('کد پستی باید ۱۰ رقم باشد.')
    address = {'recipient': text_field(data, 'recipient', 'نام گیرنده', 3), 'phone': phone, 'city': text_field(data, 'city', 'شهر', 2, 80), 'address': text_field(data, 'address', 'نشانی', 10, 1000), 'postal_code': postal}
    try:
        total = int(data.get('expected_total', -1))
        rate_id = int(data.get('rate_id', -1))
    except (TypeError, ValueError):
        raise ValidationError('مبلغ تأییدشده معتبر نیست.')
    if not settings.DEMO_MODE:
        raise BusinessError('اتصال درگاه واقعی برای این نسخه هنوز فعال نشده است.')
    listing_ids = data.get('listing_ids')
    if listing_ids is not None and (not isinstance(listing_ids, list) or any(type(value) is not int for value in listing_ids)):
        raise ValidationError('فهرست محموله‌های تأییدشده معتبر نیست.')
    order = create_checkout(request.profile, address, key, total, rate_id, listing_ids)
    return JsonResponse({'order': order_json(order)}, status=201)


@api(('GET', 'POST'), role='buyer')
def payment(request, pk):
    expire_orders()
    if request.method == 'POST':
        action = request.data.get('action')
        if action not in ('success', 'cancel'):
            raise ValidationError('عملیات پرداخت معتبر نیست.')
        order = complete_demo_payment(request.profile, pk, action)
    else:
        order = Order.objects.get(pk=pk, buyer=request.profile)
    return JsonResponse({'order': order_json(order), 'demo_mode': settings.DEMO_MODE})


@api(role='buyer')
def orders(request):
    expire_orders()
    values = Order.objects.filter(buyer=request.profile).select_related('rate').prefetch_related('lines').order_by('-pk')
    return JsonResponse({'orders': [order_json(order) for order in values[:100]]})


@api(role='seller')
def seller_dashboard(request):
    expire_orders()
    rate = current_rate()
    listings = Listing.objects.filter(seller=request.profile).select_related('seller').order_by('-pk')
    sales = Order.objects.filter(lines__seller=request.profile, status='paid').distinct().select_related('buyer', 'rate').prefetch_related('lines').order_by('-pk')
    return JsonResponse({'profile': profile_json(request.profile), 'listings': [listing_json(item, rate) for item in listings], 'orders': [order_json(order, seller=request.profile) for order in sales[:100]], 'rate': rate_json(rate)})


@api(('POST',), role='seller')
def ship(request, pk):
    line = OrderLine.objects.select_related('order').get(pk=pk, seller=request.profile, order__status='paid')
    tracking = text_field(request.data, 'tracking_code', 'کد رهگیری ارسال', 5, 80)
    with transaction.atomic():
        changed = OrderLine.objects.filter(pk=pk, shipped_at__isnull=True).update(tracking_code=tracking, shipped_at=timezone.now())
        if changed:
            Notification.objects.create(user=line.order.buyer, order=line.order, title='محمولهٔ شما ارسال شد', message=f'کد رهگیری محمولهٔ سفارش {line.order.pk}: {tracking}')
    return JsonResponse({'ok': True})


@api(authenticated=True)
def notifications(request):
    items = Notification.objects.filter(user=request.profile).order_by('-pk')[:30]
    return JsonResponse({'notifications': [{'id': item.pk, 'title': item.title, 'message': item.message, 'order_id': item.order_id, 'is_read': item.is_read, 'created_at': item.created_at.isoformat()} for item in items]})


@api(('POST',), authenticated=True)
def read_notifications(request):
    Notification.objects.filter(user=request.profile, is_read=False).update(is_read=True)
    return JsonResponse({'ok': True})
