const express = require('express')
const cors = require('cors')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcryptjs')
const { v4: uuidv4 } = require('uuid')
const db = require('./db')

const app = express()
const PORT = 3001
const SECRET = 'luxe-secret-key-2024'

app.use(cors({ origin: 'http://localhost:5173', credentials: true }))
app.use(express.json())

// ── Auth Middleware ───────────────────────────────────────────────────────────
function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1]
  if (!token) return res.status(401).json({ error: 'Unauthorized' })
  try {
    req.user = jwt.verify(token, SECRET)
    next()
  } catch { res.status(401).json({ error: 'Invalid token' }) }
}

function adminAuth(req, res, next) {
  auth(req, res, () => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' })
    next()
  })
}

// ── AUTH ─────────────────────────────────────────────────────────────────────
app.post('/api/auth/register', (req, res) => {
  const { email, password, full_name } = req.body
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' })
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
  if (existing) return res.status(409).json({ error: 'Email already registered' })
  const hash = bcrypt.hashSync(password, 10)
  const id = uuidv4()
  db.prepare('INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)').run(id, email, hash, full_name || '', 'customer')
  const user = db.prepare('SELECT id, email, full_name, role, created_at FROM users WHERE id = ?').get(id)
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, SECRET, { expiresIn: '7d' })
  res.json({ user, token })
})

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Invalid credentials' })
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, SECRET, { expiresIn: '7d' })
  const { password_hash, ...safe } = user
  res.json({ user: safe, token })
})

app.get('/api/auth/me', auth, (req, res) => {
  const user = db.prepare('SELECT id, email, full_name, phone, role, created_at FROM users WHERE id = ?').get(req.user.id)
  res.json(user)
})

app.patch('/api/auth/me', auth, (req, res) => {
  const { full_name, phone } = req.body
  db.prepare('UPDATE users SET full_name = ?, phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(full_name || '', phone || '', req.user.id)
  const user = db.prepare('SELECT id, email, full_name, phone, role, created_at FROM users WHERE id = ?').get(req.user.id)
  res.json(user)
})

// ── PRODUCTS ─────────────────────────────────────────────────────────────────
app.get('/api/products', (req, res) => {
  const { category, search, sort = 'created_at', order = 'desc', featured } = req.query
  let sql = `
    SELECT p.*, 
      ROUND(AVG(r.rating), 1) as avg_rating,
      COUNT(r.id) as review_count
    FROM products p
    LEFT JOIN reviews r ON r.product_id = p.id
    WHERE p.is_active = 1
  `
  const params = []
  if (category && category !== 'all') { sql += ' AND p.category = ?'; params.push(category) }
  if (search) { sql += ' AND (p.name LIKE ? OR p.description LIKE ?)'; params.push(`%${search}%`, `%${search}%`) }
  if (featured === '1') sql += ' AND p.is_featured = 1'
  sql += ' GROUP BY p.id'
  const sortMap = { price_asc: 'p.price ASC', price_desc: 'p.price DESC', name: 'p.name ASC', newest: 'p.created_at DESC', rating: 'avg_rating DESC' }
  sql += ` ORDER BY ${sortMap[sort] || 'p.created_at DESC'}`
  const rows = db.prepare(sql).all(...params)
  res.json(rows.map(p => ({ ...p, images: JSON.parse(p.images || '[]'), features: JSON.parse(p.features || '[]') })))
})

app.get('/api/products/:slug', (req, res) => {
  const p = db.prepare(`
    SELECT p.*, ROUND(AVG(r.rating),1) as avg_rating, COUNT(r.id) as review_count
    FROM products p LEFT JOIN reviews r ON r.product_id = p.id
    WHERE p.slug = ? AND p.is_active = 1 GROUP BY p.id
  `).get(req.params.slug)
  if (!p) return res.status(404).json({ error: 'Not found' })
  const reviews = db.prepare(`
    SELECT r.*, u.full_name, u.email FROM reviews r
    JOIN users u ON u.id = r.user_id WHERE r.product_id = ?
    ORDER BY r.created_at DESC
  `).all(p.id)
  res.json({ ...p, images: JSON.parse(p.images || '[]'), features: JSON.parse(p.features || '[]'), reviews })
})

// Admin product CRUD
app.post('/api/products', adminAuth, (req, res) => {
  const { name, slug, description, price, compare_at_price, category, images, features, badge, stock_quantity, is_featured } = req.body
  const id = uuidv4()
  db.prepare(`INSERT INTO products (id,name,slug,description,price,compare_at_price,category,images,features,badge,stock_quantity,is_featured)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, name, slug, description || '', price, compare_at_price || null, category, JSON.stringify(images || []), JSON.stringify(features || []), badge || '', stock_quantity || 0, is_featured ? 1 : 0)
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(id))
})

app.patch('/api/products/:id', adminAuth, (req, res) => {
  const { name, slug, description, price, compare_at_price, category, images, features, badge, stock_quantity, is_featured, is_active } = req.body
  db.prepare(`UPDATE products SET name=?,slug=?,description=?,price=?,compare_at_price=?,category=?,images=?,features=?,badge=?,stock_quantity=?,is_featured=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
    .run(name, slug, description || '', price, compare_at_price || null, category, JSON.stringify(images || []), JSON.stringify(features || []), badge || '', stock_quantity || 0, is_featured ? 1 : 0, is_active !== false ? 1 : 0, req.params.id)
  res.json({ ok: true })
})

app.delete('/api/products/:id', adminAuth, (req, res) => {
  db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(req.params.id)
  res.json({ ok: true })
})

// ── REVIEWS ──────────────────────────────────────────────────────────────────
app.post('/api/reviews', auth, (req, res) => {
  const { product_id, rating, comment } = req.body
  const existing = db.prepare('SELECT id FROM reviews WHERE product_id = ? AND user_id = ?').get(product_id, req.user.id)
  if (existing) {
    db.prepare('UPDATE reviews SET rating=?, comment=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(rating, comment || '', existing.id)
    return res.json({ ok: true })
  }
  const id = uuidv4()
  db.prepare('INSERT INTO reviews (id, product_id, user_id, rating, comment) VALUES (?,?,?,?,?)').run(id, product_id, req.user.id, rating, comment || '')
  res.json({ id, ok: true })
})

// ── WISHLIST ─────────────────────────────────────────────────────────────────
app.get('/api/wishlist', auth, (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, ROUND(AVG(r.rating),1) as avg_rating, COUNT(r.id) as review_count
    FROM wishlists w JOIN products p ON p.id = w.product_id
    LEFT JOIN reviews r ON r.product_id = p.id
    WHERE w.user_id = ? AND p.is_active = 1 GROUP BY p.id
  `).all(req.user.id)
  res.json(rows.map(p => ({ ...p, images: JSON.parse(p.images || '[]'), features: JSON.parse(p.features || '[]') })))
})

app.get('/api/wishlist/ids', auth, (req, res) => {
  const rows = db.prepare('SELECT product_id FROM wishlists WHERE user_id = ?').all(req.user.id)
  res.json(rows.map(r => r.product_id))
})

app.post('/api/wishlist/toggle', auth, (req, res) => {
  const { product_id } = req.body
  const existing = db.prepare('SELECT id FROM wishlists WHERE user_id = ? AND product_id = ?').get(req.user.id, product_id)
  if (existing) {
    db.prepare('DELETE FROM wishlists WHERE id = ?').run(existing.id)
    res.json({ added: false })
  } else {
    db.prepare('INSERT INTO wishlists (id, user_id, product_id) VALUES (?,?,?)').run(uuidv4(), req.user.id, product_id)
    res.json({ added: true })
  }
})

// ── COUPONS ──────────────────────────────────────────────────────────────────
app.post('/api/coupons/validate', auth, (req, res) => {
  const { code, cart_total } = req.body
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? AND is_active = 1').get(code?.toUpperCase())
  if (!coupon) return res.status(404).json({ error: 'Invalid coupon code' })
  if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) return res.status(400).json({ error: 'Coupon has expired' })
  if (cart_total < coupon.min_order_amount) return res.status(400).json({ error: `Minimum order $${coupon.min_order_amount} required` })
  if (coupon.usage_count >= coupon.usage_limit) return res.status(400).json({ error: 'Coupon usage limit reached' })
  const discount = coupon.type === 'percent'
    ? Math.min((cart_total * coupon.value) / 100, coupon.max_discount || Infinity)
    : coupon.value
  res.json({ ...coupon, discount: +discount.toFixed(2) })
})

// ── ORDERS ───────────────────────────────────────────────────────────────────
app.post('/api/orders', auth, (req, res) => {
  const { items, total_amount, discount_amount, coupon_code, shipping_address } = req.body
  const id = uuidv4()
  db.prepare(`INSERT INTO orders (id, user_id, total_amount, discount_amount, coupon_code, shipping_address, status)
    VALUES (?,?,?,?,?,?,?)`).run(id, req.user.id, total_amount, discount_amount || 0, coupon_code || null, JSON.stringify(shipping_address || {}), 'pending')
  const insertItem = db.prepare('INSERT INTO order_items (id, order_id, product_id, quantity, unit_price) VALUES (?,?,?,?,?)')
  for (const item of items) insertItem.run(uuidv4(), id, item.product_id, item.quantity, item.price)
  if (coupon_code) db.prepare('UPDATE coupons SET usage_count = usage_count + 1 WHERE code = ?').run(coupon_code)
  res.json({ id, status: 'pending' })
})

app.get('/api/orders', auth, (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id)
  const result = orders.map(o => {
    const items = db.prepare(`
      SELECT oi.*, p.name, p.images FROM order_items oi
      JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?
    `).all(o.id).map(i => ({ ...i, images: JSON.parse(i.images || '[]') }))
    return { ...o, shipping_address: JSON.parse(o.shipping_address || '{}'), items }
  })
  res.json(result)
})

app.get('/api/orders/:id', auth, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id)
    || db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) // admin fallback
  if (!o) return res.status(404).json({ error: 'Not found' })
  const items = db.prepare(`
    SELECT oi.*, p.name, p.images, p.slug FROM order_items oi
    JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?
  `).all(o.id).map(i => ({ ...i, images: JSON.parse(i.images || '[]') }))
  res.json({ ...o, shipping_address: JSON.parse(o.shipping_address || '{}'), items })
})

// Admin
app.get('/api/admin/orders', adminAuth, (req, res) => {
  const orders = db.prepare(`
    SELECT o.*, u.full_name, u.email FROM orders o
    LEFT JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC
  `).all()
  const result = orders.map(o => {
    const items = db.prepare('SELECT quantity FROM order_items WHERE order_id = ?').all(o.id)
    const total_items = items.reduce((s, i) => s + i.quantity, 0)
    return { ...o, total_items, shipping_address: JSON.parse(o.shipping_address || '{}') }
  })
  res.json(result)
})

app.patch('/api/admin/orders/:id', adminAuth, (req, res) => {
  const { status } = req.body
  db.prepare('UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(status, req.params.id)
  res.json({ ok: true })
})

// Admin customers
app.get('/api/admin/customers', adminAuth, (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.email, u.full_name, u.role, u.created_at,
      COUNT(o.id) as order_count,
      ROUND(SUM(o.total_amount), 2) as total_spent
    FROM users u LEFT JOIN orders o ON o.user_id = u.id
    GROUP BY u.id ORDER BY u.created_at DESC
  `).all()
  res.json(users)
})

// Admin stats
app.get('/api/admin/stats', adminAuth, (req, res) => {
  const revenue = db.prepare("SELECT ROUND(SUM(total_amount),2) as v FROM orders WHERE status = 'delivered'").get().v || 0
  const orders = db.prepare('SELECT COUNT(*) as v FROM orders').get().v || 0
  const customers = db.prepare("SELECT COUNT(*) as v FROM users WHERE role = 'customer'").get().v || 0
  const products = db.prepare('SELECT COUNT(*) as v FROM products WHERE is_active = 1').get().v || 0
  const recentOrders = db.prepare(`
    SELECT o.*, u.full_name, u.email FROM orders o
    LEFT JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 6
  `).all()
  const lowStock = db.prepare('SELECT id, name, stock_quantity FROM products WHERE is_active=1 AND stock_quantity < 10').all()
  res.json({ revenue, orders, customers, products, recentOrders, lowStock })
})

app.listen(PORT, () => console.log(`\n🚀 LUXE API running at http://localhost:${PORT}\n`))
