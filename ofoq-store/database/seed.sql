BEGIN;
INSERT INTO categories (slug,name_ar,name_en,position) VALUES
 ('home','الأغراض المنزلية','Home',1),
 ('cars','السيارات وملحقاتها','Cars & Accessories',2),
 ('electronics','الإلكترونيات','Electronics',3),
 ('fashion','الأزياء','Fashion',4),
 ('daily','المستلزمات اليومية','Daily Essentials',5);

INSERT INTO stores (code,name,kind,allowed_hosts) VALUES
 ('ofoq','مخزون أُفق','internal','{}'),
 ('amazon','Amazon','amazon','{www.amazon.eg,www.amazon.com,amzn.to}'),
 ('aliexpress','AliExpress','aliexpress','{www.aliexpress.com,s.click.aliexpress.com}'),
 ('noon','Noon','feed','{www.noon.com}');

INSERT INTO wallets (owner) VALUES ('platform');
INSERT INTO commission_rules (store_id,category_id,type,value) VALUES (NULL,NULL,'percent',500);

-- DEMO products (internal stock only); delete before going live.
INSERT INTO products (store_id,category_id,external_id,name_ar,name_en,price_minor,stock,rating)
SELECT s.id, c.id, v.sku, v.ar, v.en, v.price, v.stock, v.rating
FROM (VALUES
 ('home','DEMO-1','طقم أواني طهي (تجريبي)','Cookware set (demo)',245000,12,4.6),
 ('cars','DEMO-2','حامل هاتف للسيارة (تجريبي)','Car phone mount (demo)',22000,60,4.2),
 ('electronics','DEMO-3','سماعة لاسلكية (تجريبي)','Wireless headphones (demo)',139900,25,4.4),
 ('fashion','DEMO-4','حقيبة جلدية (تجريبي)','Leather bag (demo)',89000,8,4.7),
 ('daily','DEMO-5','زجاجة مياه حرارية (تجريبي)','Thermal bottle (demo)',31500,100,4.3)
) AS v(slug,sku,ar,en,price,stock,rating)
JOIN categories c ON c.slug = v.slug JOIN stores s ON s.code = 'ofoq';
COMMIT;
