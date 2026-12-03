// Sample data used only when the API is unreachable.
export const categories = [
  ['home', 'الأغراض المنزلية', 'Home'], ['cars', 'السيارات وملحقاتها', 'Cars & Accessories'], ['electronics', 'الإلكترونيات', 'Electronics'],
  ['fashion', 'الأزياء', 'Fashion'], ['daily', 'المستلزمات اليومية', 'Daily Essentials'],
].map(([slug, name_ar, name_en]) => ({ slug, name_ar, name_en }));
export const stores = [['ofoq', 'مخزون أُفق'], ['amazon', 'Amazon'], ['aliexpress', 'AliExpress'], ['noon', 'Noon']].map(([code, name]) => ({ code, name }));
export const products = [
  ['home', 'ofoq', 'طقم أواني طهي', 'Cookware set', 2450, 4.6], ['home', 'noon', 'مصباح مكتب', 'Desk lamp', 640, 4.3],
  ['cars', 'ofoq', 'حامل هاتف للسيارة', 'Car phone mount', 220, 4.2], ['cars', 'aliexpress', 'مكنسة سيارة محمولة', 'Portable car vacuum', 780, 4.0],
  ['electronics', 'ofoq', 'سماعة لاسلكية', 'Wireless headphones', 1399, 4.4], ['electronics', 'amazon', 'ساعة ذكية', 'Smart watch', 3200, 4.5],
  ['fashion', 'ofoq', 'حقيبة جلدية', 'Leather bag', 890, 4.7], ['fashion', 'noon', 'حذاء رياضي', 'Running shoes', 1250, 4.1],
  ['daily', 'ofoq', 'زجاجة مياه حرارية', 'Thermal bottle', 315, 4.3], ['daily', 'amazon', 'منظم مستلزمات', 'Storage organiser', 275, 3.9],
].map(([category, store, name_ar, name_en, egp, rating], i) => ({
  id: i + 1, category, store, name_ar, name_en, price_minor: egp * 100, rating, stock: store === 'ofoq' ? 10 : null,
  internal: store === 'ofoq', store_name: stores.find((s) => s.code === store).name,
}));
