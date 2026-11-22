from django.urls import path
from market import views

urlpatterns = [
    path('', views.index),
    path('api/health/', views.health),
    path('api/session/', views.session),
    path('api/register/', views.register),
    path('api/login/', views.signin),
    path('api/logout/', views.signout),
    path('api/market/', views.market_data),
    path('api/products/', views.products),
    path('api/products/<int:pk>/', views.product_detail),
    path('api/cart/', views.cart),
    path('api/cart/<int:pk>/', views.cart_item),
    path('api/checkout/', views.checkout),
    path('api/payments/<int:pk>/', views.payment),
    path('api/orders/', views.orders),
    path('api/orders/<int:pk>/ship/', views.ship),
    path('api/seller/', views.seller_dashboard),
    path('api/notifications/', views.notifications),
    path('api/notifications/read/', views.read_notifications),
]
