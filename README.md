# 🚀 Uzay Gemisi Simülasyonu

Tarayıcıda çalışan, Three.js ile yazılmış 3B uzay uçuş simülasyonu. Gezegenlerin etrafında dolaşabilir,
asteroit sürülerinin arasından geçebilir, yerçekimi kuyularına yakalanıp turbo ile kaçabilirsin.

## Çalıştırma

ES modülleri kullandığı için dosyayı doğrudan açmak yerine basit bir yerel sunucu ile çalıştır:

```bash
python3 -m http.server 8000
# ya da: npx serve .
```

Sonra tarayıcıda `http://localhost:8000` adresini aç. (İnternet bağlantısı gerekir; Three.js CDN'den yüklenir.)

## Özellikler

- **Gerçekçi ölçek:** 1 birim = 1 metre. Gemi ~15 m, Terra'nın yarıçapı 20 km, gaz devi Zeus 60 km,
  yıldız Helios 80 km. Gezegenler uzaktan küçük bir nokta gibi görünür, yaklaştıkça ekranı kaplar.
- **Prosedürel gezegenler (GPU shader):** kıtalar/okyanuslar, dağlar, kutup buzulları, gece şehir ışıkları,
  hareketli bulutlar, kraterli uydular, bantlı gaz devi ve büyük fırtınası, buz devi.
  Yaklaştıkça detay seviyesi (gürültü oktavı) artar.
- **Atmosfer saçılımı:** gezegen kenarında mavi hale, gün batımı kızıllığı; atmosfere girince mavi gökyüzü.
- **Halkalar:** gezegenin halkaya düşen gölgesiyle birlikte.
- **Yerçekimi:** Her gövdenin bir çekim alanı var. Çok yaklaşırsan normal motor gücü yetmez, gezegene
  doğru çekilirsin. **SHIFT (turbo)** ile kaçabilirsin. Yüzeye hızlı çarparsan gemi patlar.
- **Asteroitler:** Terra yakınında yoğun bir sürü ve Ares ile Zeus arasında dev bir asteroit kuşağı.
  Yakındaki kayalar gerçek 3B modellerdir (akış halinde üretilir), çarpışmalar gövdeye hasar verir.
- **Hiperhız (J):** gezegenler arası uzun mesafeler için; bir yerçekimi alanına yaklaşınca otomatik çıkar.
- **Görsel efektler:** bloom, motor alevleri ve egzoz parçacıkları, hız çizgileri, atmosfer girişi plazması,
  kalkan çarpma efekti, patlamalar, kamera sarsıntısı, hızla artan görüş açısı.
- **HUD:** hız, gaz/turbo/gövde göstergeleri, hedef bilgisi, hız vektörü, gezegen etiketleri,
  ekran dışı hedef oku, sistem haritası.
- **Sentezlenmiş sesler:** motor uğultusu, turbo, hiperhız, uyarı bipleri, patlamalar.

## Kontroller

| Tuş | İşlev |
| --- | --- |
| Fare | Yönlendirme (imleci merkezden uzaklaştır) |
| Ok tuşları | Yunuslama / sapma |
| A / D | Yuvarlanma (roll) |
| Q / E | Sapma (yaw) |
| W / S | Gazı artır / azalt |
| SHIFT (basılı) | **Turbo** — yerçekiminden kaçış |
| SPACE (basılı) | Fren |
| X | Gazı sıfırla |
| J | Hiperhız |
| T (basılı) | Hedefe otomatik yönel |
| TAB | Sonraki hedef |
| C | Kamera modu (takip / uzak takip / kokpit) |
| Fare tekerleği | Kamera uzaklığı |
| M | Haritayı büyüt |
| P | Duraklat |
| R | Başlangıca dön |
| H | Yardım |

## Gök cisimleri

| Ad | Tür | Yarıçap | Yüzey çekimi |
| --- | --- | --- | --- |
| Helios | Yıldız | 80 km | 14 km/s² |
| Hermes | Kayalık gezegen | 6 km | 2.6 km/s² |
| Terra | Okyanus dünyası | 20 km | 5.2 km/s² |
| Selene | Terra'nın uydusu | 5.2 km | 1.8 km/s² |
| Ares | Çöl gezegeni | 12 km | 3.6 km/s² |
| Zeus | Halkalı gaz devi | 60 km | 8 km/s² |
| Poseidon | Buz devi | 35 km | 6 km/s² |

Çekim değerleri oynanış için ayarlanmıştır: normal seyir hızı 1.5 km/s, turbo 14 km/s, hiperhız 180 km/s.

## Dosya yapısı

```
index.html            HUD ve başlangıç ekranı
css/style.css         Arayüz stilleri
js/main.js            Oyun döngüsü, fizik, kamera, girdi
js/bodies.js          Yıldız, gezegenler, uydular, atmosfer ve halkalar
js/ship.js            Uzay gemisi modeli, motor alevleri, efektler
js/asteroids.js       Asteroit sürüleri ve kuşak
js/sky.js             Yıldızlar, Samanyolu ve nebulalar
js/hud.js             Gösterge paneli, etiketler, harita
js/audio.js           Sentezlenmiş sesler
js/shaders/           GLSL gürültü ve gezegen shader'ları
```
