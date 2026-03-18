const Database = require('better-sqlite3')
const path = require('path')
const { v4: uuidv4 } = require('uuid')
const bcrypt = require('bcryptjs')

const db = new Database(path.join(__dirname, 'luxe.db'))
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

// ── Schema ────────────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    role TEXT DEFAULT 'customer' CHECK(role IN ('customer','admin')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    description TEXT DEFAULT '',
    price REAL NOT NULL,
    compare_at_price REAL,
    category TEXT NOT NULL CHECK(category IN ('electronics','fashion','beauty','home','sports')),
    images TEXT DEFAULT '[]',
    features TEXT DEFAULT '[]',
    badge TEXT DEFAULT '',
    stock_quantity INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    is_featured INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    comment TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(product_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending','processing','shipped','delivered','cancelled')),
    total_amount REAL NOT NULL,
    discount_amount REAL DEFAULT 0,
    coupon_code TEXT,
    shipping_address TEXT DEFAULT '{}',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
    quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS wishlists (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, product_id)
  );

  CREATE TABLE IF NOT EXISTS coupons (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('percent','fixed')),
    value REAL NOT NULL,
    max_discount REAL,
    min_order_amount REAL DEFAULT 0,
    usage_limit INTEGER DEFAULT 100,
    usage_count INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    expires_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
  CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
  CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
  CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
  CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
  CREATE INDEX IF NOT EXISTS idx_wishlists_user ON wishlists(user_id);
`)

// ── Seed ──────────────────────────────────────────────────────────────────────
const seedDone = db.prepare("SELECT COUNT(*) as c FROM products").get().c > 0
if (!seedDone) {
  console.log('Seeding database...')

  // Admin user
  const adminId = uuidv4()
  db.prepare('INSERT OR IGNORE INTO users (id,email,password_hash,full_name,role) VALUES (?,?,?,?,?)').run(
    adminId, 'admin@luxe.store', bcrypt.hashSync('admin123',10), 'Admin User', 'admin'
  )

  // Products
  const products = [
    { name:'Pro Wireless Headphones', slug:'pro-wireless-headphones', description:'40-hour battery, active noise cancellation, studio-quality 40mm drivers. The last headphones you will ever need.', price:299, compare_at_price:399, category:'electronics', images:['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=700&q=80','https://images.unsplash.com/photo-1484704849700-f032a568e944?w=700&q=80'], features:['40hr Battery','ANC Technology','40mm Drivers','Foldable Design','USB-C Charging'], badge:'Best Seller', stock_quantity:45, is_featured:1 },
    { name:'Smart Watch Ultra', slug:'smart-watch-ultra', description:'Medical-grade sensors, always-on display, titanium case. Track sleep, stress, and every heartbeat with precision.', price:449, compare_at_price:549, category:'electronics', images:['https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=700&q=80','https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=700&q=80'], features:['ECG Monitor','Built-in GPS','18hr Battery','50m Water Resistant','Always-On Display'], badge:'New', stock_quantity:23, is_featured:1 },
    { name:'Portable Speaker Cube', slug:'portable-speaker-cube', description:'360° immersive sound in a waterproof cube. 20 hours playtime with multi-device pairing.', price:149, compare_at_price:199, category:'electronics', images:['https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?w=700&q=80'], features:['360° Sound','IPX7 Waterproof','20hr Battery','Multi-Device Pair','Compact Design'], badge:null, stock_quantity:89, is_featured:0 },
    { name:'Mechanical Keyboard TKL', slug:'mechanical-keyboard-tkl', description:'Hot-swap switches, per-key RGB, aircraft-grade aluminum frame. The keyboard for serious creators.', price:189, compare_at_price:239, category:'electronics', images:['https://images.unsplash.com/photo-1595225476474-87563907a212?w=700&q=80'], features:['Hot-Swap Switches','Per-Key RGB','Aluminum Frame','Tenkeyless','USB-C Detachable'], badge:'Popular', stock_quantity:34, is_featured:1 },
    { name:'Cashmere Oversized Coat', slug:'cashmere-oversized-coat', description:'100% pure cashmere oversized coat. Clean architectural silhouette that works dressed up or down.', price:389, compare_at_price:520, category:'fashion', images:['https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=700&q=80'], features:['100% Cashmere','Oversized Fit','Two Deep Pockets','XS–XXL Available','Dry Clean Only'], badge:'Premium', stock_quantity:18, is_featured:1 },
    { name:'Italian Leather Crossbody', slug:'italian-leather-crossbody', description:'Full-grain Italian leather with gold-tone hardware. Roomy compartment, adjustable strap, timeless design.', price:245, compare_at_price:310, category:'fashion', images:['https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=700&q=80'], features:['Full-Grain Leather','Gold Hardware','Adjustable Strap','3 Compartments','Dust Bag Included'], badge:'Trending', stock_quantity:34, is_featured:1 },
    { name:'Silk Wrap Dress', slug:'silk-wrap-dress', description:'100% silk wrap dress. Fluid drape, adjustable tie waist. Transitions from day meetings to evening events.', price:185, compare_at_price:245, category:'fashion', images:['https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=700&q=80'], features:['100% Mulberry Silk','Wrap Silhouette','Adjustable Waist','Fully Lined','XS–XL'], badge:'New', stock_quantity:27, is_featured:0 },
    { name:'Vitamin C Radiance Serum', slug:'vitamin-c-radiance-serum', description:'15% Vitamin C + Ferulic Acid formula. Clinically proven to reduce dark spots 87% in 8 weeks.', price:120, compare_at_price:165, category:'beauty', images:['https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=700&q=80'], features:['15% Vitamin C','Ferulic Acid','Fragrance-Free','All Skin Types','30ml Airless Pump'], badge:'Best Seller', stock_quantity:112, is_featured:1 },
    { name:'Luxury Eau de Parfum No.7', slug:'luxury-parfum-no7', description:'Bergamot & black pepper top, iris & violet heart, amber & vetiver base. 12-hour longevity.', price:220, compare_at_price:280, category:'beauty', images:['https://images.unsplash.com/photo-1541643600914-78b084683702?w=700&q=80'], features:['EDP Concentration','100ml Bottle','12hr Longevity','Unisex Fragrance','French Manufacture'], badge:'Exclusive', stock_quantity:56, is_featured:1 },
    { name:'Jade Facial Roller Set', slug:'jade-facial-roller-set', description:'Genuine nephrite jade roller and gua sha stone. Reduces puffiness and improves absorption of serums.', price:68, compare_at_price:95, category:'beauty', images:['https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=700&q=80'], features:['100% Nephrite Jade','Dual-Ended Roller','Gua Sha Stone Included','Velvet Storage Pouch','Certificate of Authenticity'], badge:'Sale', stock_quantity:145, is_featured:0 },
    { name:'Linen Throw Pillow Set', slug:'linen-throw-pillow-set', description:'Set of 4 stonewashed linen throw pillows. Removable covers, machine washable, insert included.', price:95, compare_at_price:130, category:'home', images:['https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=700&q=80'], features:['Set of 4','Stonewashed Belgian Linen','Machine Washable Covers','Inserts Included','50cm × 50cm'], badge:'New', stock_quantity:43, is_featured:1 },
    { name:'Ceramic Candle Collection', slug:'ceramic-candle-collection', description:'3 hand-poured soy wax candles in artisan ceramic vessels. 60-hour burn time, complex fragrance layers.', price:78, compare_at_price:98, category:'home', images:['https://images.unsplash.com/photo-1602143407151-7111542de6e8?w=700&q=80'], features:['Set of 3','100% Soy Wax','Artisan Ceramic Vessels','60hr Burn Each','Reusable Vessels'], badge:'Popular', stock_quantity:62, is_featured:0 },
    { name:'Performance Yoga Mat', slug:'performance-yoga-mat', description:'6mm natural tree rubber with moisture-wicking microfiber top. Alignment lines, carrying strap included.', price:88, compare_at_price:115, category:'sports', images:['https://images.unsplash.com/photo-1601925260368-ae2f83cf8b7f?w=700&q=80'], features:['Natural Tree Rubber','Microfiber Top Layer','6mm Cushioning','Alignment Lines','Carrying Strap'], badge:'Best Seller', stock_quantity:87, is_featured:1 },
    { name:'Merino Wool Running Tee', slug:'merino-running-tee', description:'100% merino wool. Temperature-regulating, naturally odor-resistant, flatlock seams. UPF 50+ protection.', price:75, compare_at_price:99, category:'sports', images:['https://images.unsplash.com/photo-1571945153237-4929e783af4a?w=700&q=80'], features:['100% Merino Wool','Anti-Odor Natural','UPF 50+','Flatlock Seams','XS–XXL'], badge:'New', stock_quantity:56, is_featured:1 },
  ]

  const insertProduct = db.prepare(`INSERT OR IGNORE INTO products (id,name,slug,description,price,compare_at_price,category,images,features,badge,stock_quantity,is_featured)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)

  for (const p of products) {
    insertProduct.run(uuidv4(), p.name, p.slug, p.description, p.price, p.compare_at_price || null, p.category,
      JSON.stringify(p.images), JSON.stringify(p.features), p.badge || '', p.stock_quantity, p.is_featured)
  }

  // Coupons
  const insertCoupon = db.prepare('INSERT OR IGNORE INTO coupons (id,code,type,value,max_discount,min_order_amount,usage_limit) VALUES (?,?,?,?,?,?,?)')
  insertCoupon.run(uuidv4(), 'WELCOME10', 'percent', 10, 50, 0, 1000)
  insertCoupon.run(uuidv4(), 'LUXE20', 'percent', 20, 100, 100, 500)
  insertCoupon.run(uuidv4(), 'SAVE30', 'fixed', 30, null, 150, 200)

  console.log('✓ Database seeded with 14 products, 3 coupons, 1 admin user')
  console.log('  Admin login: admin@luxe.store / admin123')
}

module.exports = db
