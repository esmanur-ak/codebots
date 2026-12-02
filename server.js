const express = require('express');
const session = require('express-session');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

const app = express();

// HTTP isteklerini HTTPS'e yönlendir (Localhost hariç)
app.use((req, res, next) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const isLocal = req.headers.host.includes('localhost') || req.headers.host.includes('127.0.0.1');
    if (!isHttps && !isLocal) {
        return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }
    next();
});

// ==========================================
// SEO VE STATİK DOSYA ROTALARI (BURAYA EKLENDİ)
// ==========================================
app.get('/robots.txt', (req, res) => {
    res.sendFile(path.join(__dirname, 'robots.txt'));
});

app.get('/sitemap.xml', (req, res) => {
    res.sendFile(path.join(__dirname, 'sitemap.xml'));
});
// ===

// ==========================================
// STATİK DOSYA VE FAVICON AYARLARI (GÜNCELLENDİ)
// ==========================================
// Tarayıcının doğrudan /favicon.ico isteğine ana dizindeki dosyayı göndererek cevap veriyoruz
app.get('/favicon.ico', (req, res) => {
    res.sendFile(path.join(__dirname, 'favicon.ico'));
});

// GÜVENLİK: Hassas dosyalara doğrudan erişimi engelle
app.use((req, res, next) => {
    const yasakliUzantilar = ['.js', '.json', '.env', '.sql'];
    const yasakliKlasorler = ['/node_modules', '/.git'];

    if (yasakliUzantilar.some(ext => req.path.endsWith(ext)) ||
        yasakliKlasorler.some(folder => req.path.startsWith(folder))) {
        return res.status(403).send('Erişim reddedildi.');
    }
    next();
});

// Statik dosyalar için ana dizini dışarıya açıyoruz
app.use(express.static(__dirname));

const PORT = process.env.PORT || 3000;

// Görsellerin kaydedileceği klasörü oluşturuyoruz (yoksa)
const uploadDir = path.join(__dirname, 'uploads', 'referanslar');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uzanti = path.extname(file.originalname);
        cb(null, 'ref-' + Date.now() + uzanti);
    }
});
const upload = multer({ storage: storage });

// Gelen JSON / form verilerini okuyabilmek için middleware'ler
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Yüklenen görsellerin tarayıcıdan erişilebilir olması için statik yol tanımlaması
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(session({
    secret: 'codebots-gizli-anahtar-2026',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 4 }
}));

// MySQL Veri Tabanı Bağlantısı
const db = require('./db');

// Veritabanı bağlantısını test et (Havuz yapısına uygun test)
db.query('SELECT 1')
    .then(() => {
        console.log('🚀 MySQL Veri Tabanına Başarıyla Bağlanıldı!');
    })
    .catch((err) => {
        console.error('MySQL bağlantı hatası:', err);
    });

// ==========================================
// ADMIN PANELİ ŞİFRE KORUMASI
// ==========================================
const ADMIN_KULLANICI_ADI = 'elifgök';
const ADMIN_SIFRESI = '1mühendis3';

function adminSayfaKontrol(req, res, next) {
    if (req.session && req.session.adminGirisYapti) {
        next();
    } else {
        res.redirect('/admin-giris.html');
    }
}

function adminApiKontrol(req, res, next) {
    if (req.session && req.session.adminGirisYapti) {
        next();
    } else {
        res.status(401).json({ error: 'Yetkisiz erişim. Lütfen giriş yapın.' });
    }
}

app.post('/api/admin/giris', (req, res) => {
    const { kullaniciAdi, sifre } = req.body;
    if (kullaniciAdi === ADMIN_KULLANICI_ADI && sifre === ADMIN_SIFRESI) {
        req.session.adminGirisYapti = true;
        res.json({ basarili: true });
    } else {
        res.status(401).json({ error: 'Kullanıcı adı veya şifre yanlış' });
    }
});

app.post('/api/admin/cikis', (req, res) => {
    req.session.destroy(() => {
        res.json({ basarili: true });
    });
});

app.get('/admin', adminSayfaKontrol, (req, res) => {
    res.sendFile(path.join(__dirname, 'admin-korumali', 'admin.html'));
});

// ==========================================
// KURSLAR API YOLLARI (TAM SİSTEM - CRUD)
// ==========================================
app.get('/api/kurslar', async (req, res) => {
    try {
        const sql = 'SELECT id, baslik AS kurs_adi, hedef_yas AS yas_grubu, aciklama, resim FROM kurslar';
        const [results] = await db.query(sql);
        res.json(results);
    } catch (err) {
        console.error('Kurslar çekilirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.post('/api/kurslar', async (req, res) => {
    const { kurs_adi, yas_grubu, aciklama } = req.body;
    const adi = kurs_adi || req.body.kursAdi || req.body.kurs_adi;
    const yas = yas_grubu || req.body.yasGrubu || req.body.yas_grubu;
    const icerik = aciklama || req.body.aciklama;

    try {
        const sql = 'INSERT INTO kurslar (baslik, hedef_yas, aciklama) VALUES (?, ?, ?)';
        const [result] = await db.query(sql, [adi, yas, icerik]);
        res.status(201).json({ message: 'Kurs başarıyla eklendi', id: result.insertId });
    } catch (err) {
        console.error('Veri tabanına kurs eklenirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.put('/api/kurslar/:id', async (req, res) => {
    const { id } = req.params;
    const { kurs_adi, yas_grubu, aciklama } = req.body;
    const adi = kurs_adi || req.body.kursAdi || req.body.kurs_adi;
    const yas = yas_grubu || req.body.yasGrubu || req.body.yas_grubu;
    const icerik = aciklama || req.body.aciklama;

    try {
        const sql = 'UPDATE kurslar SET baslik = ?, hedef_yas = ?, aciklama = ? WHERE id = ?';
        await db.query(sql, [adi, yas, icerik, id]);
        res.json({ message: 'Kurs başarıyla güncellendi.' });
    } catch (err) {
        console.error('Kurs güncellenirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.delete('/api/kurslar/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const sql = 'DELETE FROM kurslar WHERE id = ?';
        await db.query(sql, [id]);
        res.json({ message: 'Kurs başarıyla silindi.' });
    } catch (err) {
        console.error('Kurs silinirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

// ==========================================
// REFERANSLAR (İŞ BİRLİKLERİ) API YOLLARI
// ==========================================
app.get('/api/referanslar', async (req, res) => {
    try {
        const sql = 'SELECT * FROM referanslar ORDER BY id DESC';
        const [results] = await db.query(sql);
        res.json(results);
    } catch (err) {
        console.error('Referanslar çekilirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.post('/api/referanslar', upload.single('gorsel'), async (req, res) => {
    const { kurum_adi, kategori, baslik, aciklama } = req.body;

    if (!req.file) {
        return res.status(400).json({ error: 'Görsel yüklenmedi.' });
    }

    const gorselYolu = '/uploads/referanslar/' + req.file.filename;

    try {
        const sql = 'INSERT INTO referanslar (kurum_adi, kategori, baslik, aciklama, gorsel) VALUES (?, ?, ?, ?, ?)';
        const [result] = await db.query(sql, [kurum_adi, kategori, baslik, aciklama, gorselYolu]);
        res.status(201).json({ message: 'İş birliği başarıyla eklendi', id: result.insertId });
    } catch (err) {
        console.error('Referans eklenirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.put('/api/referanslar/:id', upload.single('gorsel'), async (req, res) => {
    const { id } = req.params;
    const { kurum_adi, kategori, baslik, aciklama } = req.body;

    try {
        if (req.file) {
            const gorselYolu = '/uploads/referanslar/' + req.file.filename;
            const sql = 'UPDATE referanslar SET kurum_adi = ?, kategori = ?, baslik = ?, aciklama = ?, gorsel = ? WHERE id = ?';
            await db.query(sql, [kurum_adi, kategori, baslik, aciklama, gorselYolu, id]);
        } else {
            const sql = 'UPDATE referanslar SET kurum_adi = ?, kategori = ?, baslik = ?, aciklama = ? WHERE id = ?';
            await db.query(sql, [kurum_adi, kategori, baslik, aciklama, id]);
        }
        res.json({ message: 'İş birliği başarıyla güncellendi.' });
    } catch (err) {
        console.error('Referans güncellenirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.delete('/api/referanslar/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const sql = 'DELETE FROM referanslar WHERE id = ?';
        await db.query(sql, [id]);
        res.json({ message: 'İş birliği başarıyla silindi.' });
    } catch (err) {
        console.error('Referans silinirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

// ==========================================
// MESAJLAR API YOLLARI
// ==========================================
app.post('/api/mesajlar', async (req, res) => {
    const { ad_soyad, e_posta, konu, mesaj } = req.body;
    const email = e_posta || req.body.e_posta || req.body.eposta;

    try {
        const sql = 'INSERT INTO mesajlar (ad_soyad, eposta, konu, mesaj) VALUES (?, ?, ?, ?)';
        await db.query(sql, [ad_soyad, email, konu, mesaj]);
        res.status(200).json({ message: 'Mesaj başarıyla kaydedildi!' });
    } catch (err) {
        console.error('Mesaj kaydedilirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.get('/api/mesajlar', async (req, res) => {
    try {
        const sql = 'SELECT id, ad_soyad, eposta AS e_posta, konu, mesaj, okundu_mu, olusturulma_tarihi AS tarih FROM mesajlar ORDER BY olusturulma_tarihi DESC';
        const [results] = await db.query(sql);
        res.json(results);
    } catch (err) {
        console.error('Mesajlar çekilirken hata oluştu:', err);
        return res.status(500).json({ error: 'Veri tabanı hatası' });
    }
});

app.delete('/api/mesajlar/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const sql = 'DELETE FROM mesajlar WHERE id = ?';
        await db.query(sql, [id]);
        res.json({ message: 'Mesaj başarıyla silindi.' });
    } catch (err) {
        console.error('Mesaj silinirken hata oluştu:', err);
        return res.status(500).json5({ error: 'Veri tabanı hatası' });
    }
});

// TABLO YAPILARINI KONTROL ETMEK İÇİN GEÇİCİ ROTA
app.get('/api/tablo-kontrol', async (req, res) => {
    try {
        const [kurslarYapisi] = await db.query('DESCRIBE kurslar');
        const [referanslarYapisi] = await db.query('DESCRIBE referanslar');
        const [mesajlarYapisi] = await db.query('DESCRIBE mesajlar');

        res.json({
            kurslar: kurslarYapisi,
            referanslar: referanslarYapisi,
            mesajlar: mesajlarYapisi
        });
    } catch (err) {
        res.status(500).json({
            error: "Tablo yapısı okunurken hata oluştu!",
            detay: err.message
        });
    }
});

// Sunucuyu başlat
app.listen(PORT, () => {
    console.log(`Sunucu http://localhost:${PORT} adresinde tıkır tıkır çalışıyor!`);
});