import json
from datetime import timedelta
from django.contrib.auth.models import User
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from .models import CartItem, Listing, Notification, Order, Profile, Rate
from .services import BusinessError, create_checkout, current_rate, expire_orders, price_for


@override_settings(DEMO_MODE=True)
class MarketplaceTests(TestCase):
    def setUp(self):
        self.seller = self.profile('seller', '09120000002')
        self.seller2 = self.profile('seller', '09120000003')
        self.buyer = self.profile('buyer', '09120000001')
        self.buyer2 = self.profile('buyer', '09120000004')
        self.rate = Rate.objects.create(rial_per_gram=4000000, source_time=timezone.now(), is_demo=True)
        self.one = Listing.objects.create(seller=self.seller, kind='grain', weight_mg=100000, purity=999, city='تهران')
        self.two = Listing.objects.create(seller=self.seller2, kind='melted', weight_mg=50000, purity=925, city='اصفهان')
        self.client.force_login(self.buyer.user)
        self.address = {'recipient': 'خریدار نمونه', 'phone': '09120000001', 'city': 'تهران', 'address': 'خیابان نمونه، پلاک ۱۰، واحد ۲', 'postal_code': '1234567890'}

    def profile(self, role, phone):
        user = User.objects.create_user(username=f'{role}:{phone}', password='SilverTest!2040')
        return Profile.objects.create(user=user, role=role, name='نمونه', phone=phone, email='example@example.test', store_name='فروشگاه نمونه' if role == 'seller' else '')

    def post(self, path, data=None, client=None):
        return (client or self.client).post('/api' + path, data=json.dumps(data or {}), content_type='application/json')

    def make_order(self, both=True):
        CartItem.objects.create(buyer=self.buyer, listing=self.one)
        if both:
            CartItem.objects.create(buyer=self.buyer, listing=self.two)
        total = price_for(self.one, self.rate) + (price_for(self.two, self.rate) if both else 0)
        response = self.post('/checkout/', {**self.address, 'key': 'stable-checkout-key-001', 'expected_total': total, 'rate_id': self.rate.pk})
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()['order']

    def test_price_uses_weight_purity_and_server_rate(self):
        self.assertEqual(price_for(self.one, self.rate), 400000000)
        self.assertEqual(price_for(self.two, self.rate), 185185185)
        self.client.force_login(self.seller.user)
        response = self.post('/products/', {'kind': 'grain', 'weight': '10.125', 'purity': '999', 'city': 'تهران', 'price_rials': 1})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['listing']['price_rials'], 40500000)
        self.assertEqual(self.post('/products/', {'kind': 'bar', 'weight': '10', 'purity': '999', 'city': 'تهران'}).status_code, 400)

    def test_cart_is_idempotent_and_isolated_by_buyer(self):
        for _ in range(2):
            self.assertEqual(self.post(f'/cart/{self.one.pk}/').status_code, 200)
        self.assertEqual(CartItem.objects.filter(buyer=self.buyer).count(), 1)
        self.client.force_login(self.buyer2.user)
        self.assertEqual(self.client.get('/api/cart/').json()['items'], [])
        self.client.delete(f'/api/cart/{self.one.pk}/', data='{}', content_type='application/json')
        self.assertEqual(CartItem.objects.filter(buyer=self.buyer).count(), 1)

    def test_checkout_reservation_payment_and_notifications_are_atomic(self):
        order = self.make_order()
        self.one.refresh_from_db()
        self.assertEqual(self.one.state, 'reserved')
        self.assertEqual(Notification.objects.count(), 0)
        self.assertEqual(order['lines'][0]['seller_phone'], '')
        for _ in range(2):
            response = self.post(f'/payments/{order["id"]}/', {'action': 'success'})
            self.assertEqual(response.status_code, 200)
        self.one.refresh_from_db()
        self.assertEqual(self.one.state, 'sold')
        self.assertEqual(Notification.objects.count(), 3)
        self.assertEqual(CartItem.objects.filter(buyer=self.buyer).count(), 0)
        self.assertEqual(self.client.get('/api/products/').json()['listings'], [])
        self.client.force_login(self.seller.user)
        sale = self.client.get('/api/seller/').json()['orders'][0]
        self.assertEqual(len(sale['lines']), 1)
        self.assertEqual(sale['total_rials'], 400000000)
        self.assertEqual(sale['delivery']['phone'], self.address['phone'])
        foreign_line = Order.objects.get(pk=order['id']).lines.get(seller=self.seller2)
        self.assertEqual(self.post(f'/orders/{foreign_line.pk}/ship/', {'tracking_code': 'TRACK12345'}).status_code, 404)

    def test_quote_retry_returns_same_order(self):
        order = self.make_order(False)
        response = self.post('/checkout/', {**self.address, 'key': 'stable-checkout-key-001', 'expected_total': order['total_rials'], 'rate_id': self.rate.pk})
        self.assertEqual(response.json()['order']['id'], order['id'])
        self.assertEqual(Order.objects.count(), 1)

    def test_competing_buyer_cannot_reserve_same_lot(self):
        self.make_order(False)
        CartItem.objects.create(buyer=self.buyer2, listing=self.one)
        self.client.force_login(self.buyer2.user)
        response = self.post('/checkout/', {**self.address, 'key': 'another-checkout-key-02', 'expected_total': 400000000, 'rate_id': self.rate.pk})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(Order.objects.count(), 1)

    def test_cancellation_and_expiration_release_inventory(self):
        order = self.make_order(False)
        self.assertEqual(self.post(f'/payments/{order["id"]}/', {'action': 'cancel'}).status_code, 200)
        self.one.refresh_from_db()
        self.assertEqual(self.one.state, 'available')
        second = create_checkout(self.buyer, self.address, 'second-checkout-key-002', 400000000, self.rate.pk)
        Order.objects.filter(pk=second.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
        expire_orders()
        self.one.refresh_from_db()
        self.assertEqual(self.one.state, 'available')
        self.assertEqual(self.post(f'/payments/{second.pk}/', {'action': 'success'}).status_code, 409)

    def test_changed_amount_and_stale_live_rate_require_new_confirmation(self):
        CartItem.objects.create(buyer=self.buyer, listing=self.one)
        data = {**self.address, 'key': 'new-checkout-key-0001', 'expected_total': 1, 'rate_id': self.rate.pk}
        self.assertEqual(self.post('/checkout/', data).status_code, 409)
        stale = Rate.objects.create(rial_per_gram=4200000, source_time=timezone.now() - timedelta(hours=2))
        self.assertEqual(current_rate().pk, stale.pk)
        data.update(expected_total=420000000, rate_id=stale.pk)
        self.assertEqual(self.post('/checkout/', data).status_code, 409)
        self.assertEqual(Order.objects.count(), 0)

    def test_roles_and_private_order_access(self):
        self.assertEqual(self.client.get('/api/seller/').status_code, 403)
        order = self.make_order(False)
        self.client.force_login(self.buyer2.user)
        self.assertEqual(self.client.get(f'/api/payments/{order["id"]}/').status_code, 404)
        self.assertEqual(self.client.get('/api/orders/').json()['orders'], [])
        self.client.force_login(self.seller.user)
        self.assertEqual(self.client.get('/api/cart/').status_code, 403)

    def test_seller_cannot_withdraw_reserved_lot(self):
        self.make_order(False)
        self.client.force_login(self.seller.user)
        response = self.client.delete(f'/api/products/{self.one.pk}/', data='{}', content_type='application/json')
        self.assertEqual(response.status_code, 409)

    @override_settings(DEMO_MODE=False)
    def test_real_mode_cannot_mark_demo_payment_as_paid(self):
        order = Order.objects.create(buyer=self.buyer, key='production-test-key', total_rials=400000000, rate=self.rate, expires_at=timezone.now() + timedelta(minutes=10), **self.address)
        response = self.post(f'/payments/{order.pk}/', {'action': 'success'})
        self.assertEqual(response.status_code, 409)
        order.refresh_from_db()
        self.assertEqual(order.status, 'pending')

    def test_csrf_is_required_for_mutations(self):
        client = Client(enforce_csrf_checks=True)
        data = {'role': 'buyer', 'phone': self.buyer.phone, 'password': 'SilverTest!2040'}
        self.assertEqual(self.post('/login/', data, client).status_code, 403)
        client.get('/api/session/')
        token = client.cookies['noghre_v2_csrf'].value
        response = client.post('/api/login/', data=json.dumps(data), content_type='application/json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)

    def test_registration_normalizes_digits_and_validates_bank_account(self):
        self.client.logout()
        response = self.post('/register/', {'role': 'buyer', 'name': 'کاربر تازه', 'phone': '۰۹۱۲۳۴۵۶۷۸۹', 'email': 'new@example.test', 'password': 'NewSilver!2040'})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['user']['phone'], '09123456789')
        self.assertEqual(response.json()['user']['role'], 'buyer')
        self.client.logout()
        data = {'role': 'seller', 'name': 'فروشنده تازه', 'phone': '09123456788', 'email': 'seller@example.test', 'password': 'NewSilver!2040', 'store_name': 'فروشگاه تازه', 'city': 'تهران', 'account_number': '1234567890', 'iban': 'IR' + '0' * 24}
        self.assertEqual(self.post('/register/', data).status_code, 400)
        body = '0540102680020817909002'
        check = 98 - int(body + '182700') % 97
        data['iban'] = f'IR{check:02d}{body}'
        self.assertEqual(self.post('/register/', data).status_code, 201)

    def test_changed_cart_with_equal_total_is_not_silently_accepted(self):
        CartItem.objects.create(buyer=self.buyer, listing=self.one)
        response = self.post('/checkout/', {**self.address, 'key': 'basket-version-key-01', 'expected_total': 400000000, 'rate_id': self.rate.pk, 'listing_ids': [self.two.pk]})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(Order.objects.count(), 0)
