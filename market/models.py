from django.conf import settings
from django.db import models


class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    role = models.CharField(max_length=10, choices=[('buyer', 'خریدار'), ('seller', 'فروشنده')])
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=11)
    email = models.EmailField()
    store_name = models.CharField(max_length=120, blank=True)
    city = models.CharField(max_length=80, blank=True)
    iban = models.CharField(max_length=26, blank=True)
    account_number = models.CharField(max_length=30, blank=True)


class Rate(models.Model):
    rial_per_gram = models.PositiveBigIntegerField()
    source_time = models.DateTimeField()
    received_at = models.DateTimeField(auto_now_add=True)
    change_pct = models.DecimalField(max_digits=8, decimal_places=3, null=True)
    is_demo = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['source_time', 'is_demo'], name='v2_unique_rate_timestamp')]


class Listing(models.Model):
    seller = models.ForeignKey(Profile, on_delete=models.PROTECT)
    kind = models.CharField(max_length=10, choices=[('grain', 'ساچمه'), ('melted', 'آب‌شده')])
    weight_mg = models.PositiveIntegerField()
    purity = models.PositiveSmallIntegerField(default=999)
    city = models.CharField(max_length=80)
    description = models.TextField(blank=True)
    state = models.CharField(max_length=12, default='available', choices=[('available', 'موجود'), ('reserved', 'رزرو'), ('sold', 'فروخته‌شده'), ('withdrawn', 'حذف‌شده')])
    reserved_order = models.ForeignKey('Order', null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)


class CartItem(models.Model):
    buyer = models.ForeignKey(Profile, on_delete=models.CASCADE)
    listing = models.ForeignKey(Listing, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['buyer', 'listing'], name='v2_unique_cart_item')]


class Order(models.Model):
    buyer = models.ForeignKey(Profile, on_delete=models.PROTECT)
    key = models.CharField(max_length=64)
    status = models.CharField(max_length=12, default='pending', choices=[('pending', 'در انتظار پرداخت'), ('paid', 'آمادهٔ ارسال'), ('cancelled', 'لغوشده'), ('expired', 'منقضی‌شده')])
    total_rials = models.PositiveBigIntegerField()
    rate = models.ForeignKey(Rate, on_delete=models.PROTECT)
    recipient = models.CharField(max_length=120)
    phone = models.CharField(max_length=11)
    address = models.TextField()
    postal_code = models.CharField(max_length=10)
    city = models.CharField(max_length=80)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True)
    payment_reference = models.CharField(max_length=64, blank=True)
    demo_payment = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['buyer', 'key'], name='v2_unique_checkout_key')]


class OrderLine(models.Model):
    order = models.ForeignKey(Order, related_name='lines', on_delete=models.CASCADE)
    listing = models.ForeignKey(Listing, on_delete=models.PROTECT)
    seller = models.ForeignKey(Profile, on_delete=models.PROTECT)
    kind = models.CharField(max_length=10)
    weight_mg = models.PositiveIntegerField()
    purity = models.PositiveSmallIntegerField()
    amount_rials = models.PositiveBigIntegerField()
    seller_name = models.CharField(max_length=120)
    seller_phone = models.CharField(max_length=11)
    tracking_code = models.CharField(max_length=80, blank=True)
    shipped_at = models.DateTimeField(null=True)


class Notification(models.Model):
    user = models.ForeignKey(Profile, on_delete=models.CASCADE)
    title = models.CharField(max_length=150)
    message = models.TextField()
    order = models.ForeignKey(Order, null=True, on_delete=models.CASCADE)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class AuthAttempt(models.Model):
    key = models.CharField(max_length=150, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
