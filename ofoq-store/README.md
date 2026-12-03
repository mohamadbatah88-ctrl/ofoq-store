# أُفق — منصة تجارة إلكترونية وتجميع متاجر (نسخة أولى)

## هيكل المشروع
```
ofoq-store/
├── database/          schema.sql (الجداول) · seed.sql (أقسام ومتاجر ومنتجات تجريبية)
├── backend/           Node.js 22 + PostgreSQL
│   ├── src/lib/            الأمان، الموجّه، التحقق من المدخلات
│   ├── src/routes/         auth · catalog · admin · webhooks
│   ├── src/services/       الطلبات، العمولات، المحفظة، الأفلييت
│   │   ├── payments/       stripe · paymob
│   │   └── integrations/   amazon · aliexpress · feed (Noon) · الطبقة الموحدة
│   ├── src/scripts/        create-owner.js
│   └── test/               اختبارات الوحدة والتكامل
├── frontend/          React (يُبنى بـ esbuild)
│   └── src/                App · components · i18n · api · styles
├── .env.example
└── docker-compose.yml
```

## التشغيل محليًا (يتطلب Node 22 و Docker)
```bash
cp .env.example .env          # ضع JWT_SECRET و ENCRYPTION_KEY (openssl rand -hex 32) وبيانات المالك
docker compose up -d          # ينشئ القاعدة ويطبق schema.sql و seed.sql
cd frontend && npm install && npm run build
cd ../backend && npm install && npm run create-owner && npm start
# http://localhost:4000
```
الاختبارات: `npm test` داخل backend. اختبار التكامل يحتاج `TEST_DATABASE_URL` لقاعدة **جديدة** عليها schema.sql و seed.sql.

## قاعدة البيانات
| الجدول | الغرض |
|---|---|
| users | المستخدمون؛ مالك واحد فقط (فهرس فريد) |
| categories, stores, products | الأقسام والمتاجر والمنتجات |
| api_settings, sync_jobs, exchange_rates | مفاتيح الربط (مشفرة) ومهام المزامنة وأسعار الصرف |
| orders, order_items | الطلبات، والعمولة مثبتة وقت الشراء |
| commission_rules | نسبة أو مبلغ ثابت، حسب المتجر و/أو القسم |
| affiliate_clicks, affiliate_conversions | نقرات ومبيعات المتاجر الخارجية |
| wallets, wallet_transactions, withdrawals | محفظة بسجل غير قابل للتعديل |
| daily_visits | الزيارات |

المبالغ كلها أعداد صحيحة بالقروش. العمولة المئوية بنقاط الأساس (750 = 7.5%).

## نقاط الاتصال
عامة:
- `GET /api/categories` · `GET /api/stores`
- `GET /api/products?q&category&store&min&max&rating&sort&page` (min/max بالقروش)
- `GET /api/search/suggest?q` · `POST /api/visits`
- `GET /api/out/:id` تحويل أفلييت مع تسجيل النقرة
- `POST /api/orders` `{email,phone,address,provider,items:[{productId,quantity}]}`
- `POST /api/auth/register | login | logout`
- `POST /api/webhooks/stripe | paymob` (موقعة)

للمالك فقط (`/api/admin`، كوكي الجلسة + ترويسة `X-CSRF-Token` المعادة من login):
- `GET|POST /products` · `PUT|DELETE /products/:id`
  `{storeId,categoryId,nameAr,nameEn,priceMinor,stock | affiliateUrl,imageUrl?}`
- `GET /stores` · `PUT /stores/:id/keys` · `POST /stores/:id/jobs` `{categoryId,keyword}` · `POST /stores/:id/sync`
- `PUT /exchange-rates/:currency` `{rateToEgp}`
- `GET|PUT /commission-rules` `{storeId?,categoryId?,type,value}`
- `POST /conversions` `{storeCode,externalRef,saleMinor,commissionMinor?,status,clickId?}`
- `GET /orders` · `POST /orders/:id/refund` · `POST /orders/expire`
- `GET /wallet` · `POST /wallet/withdrawals` · `POST /wallet/withdrawals/:id/settle`
- `GET /stats`

مفاتيح المتاجر:
- amazon: `clientId, clientSecret, partnerTag, marketplace?, tokenUrl?`
- aliexpress: `appKey, appSecret, trackingId, language?`
- noon (ملف منتجات): `feedUrl, token?`

## العمولات والمحفظة
- بيع من مخزونك: تُسجل عمولة المنصة عند وصول إشعار دفع موقّع. إجمالي المبيعات يظهر في `/stats`.
- بيع خارجي: المتجر هو من يدفع لك. تستورد تقرير المبيعات؛ العمولة `pending` ثم `approved` فتصبح متاحة. لا تستطيع اقتطاع عمولة من متجر خارجي بنفسك.
- المحفظة **سجل محاسبي**: طلب السحب لا يحوّل أموالًا. التحويل يتم من لوحة بوابة الدفع أو البنك ثم تُسوّى العملية.

## قبل الإطلاق
- [ ] اختبار Stripe و Paymob بمفاتيح الاختبار (تحقق من دعم Stripe لبلد حسابك).
- [ ] التأكد من مسارات وحقول Amazon Creators API و AliExpress من توثيق حسابك؛ لم تُجرَّب على الخدمة الحقيقية. Amazon تشترط حساب Associates معتمدًا ومبيعات مؤهلة حديثة.
- [ ] مراجعة شروط كل برنامج أفلييت بخصوص عرض الأسعار ومدة تخزينها.
- [ ] حذف المنتجات التجريبية، وتفعيل HTTPS و `NODE_ENV=production`، و `DATABASE_SSL=true` إن لزم.
- [ ] جدولة `/orders/expire` (حاليًا يدوي) لإعادة المخزون المحجوز.
- [ ] Redis لتحديد المعدل عند تشغيل أكثر من نسخة، ونسخ احتياطي للقاعدة.

## غير مشمول في هذه النسخة
واجهة رسومية للوحة المالك (المسارات جاهزة)، Fawry، سلة متعددة المنتجات في الواجهة، تأكيد البريد واستعادة كلمة المرور، والتحقق بخطوتين.
