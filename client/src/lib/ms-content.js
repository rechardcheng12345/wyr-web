// Bahasa Malaysia text for the /ms/ pages (see locales.js for which pages those are). Product names, model
// numbers, chip details and prices are never translated: names and prices come from the database as usual.
// Like category-intros.js, this says only what the products are, so update it when they change. Editing a
// product's English description or questions in the admin doesn't change the text here.
// No imports, so server/src/seo.js reads the same titles and descriptions.

export const MS_HOME_META = {
  title: "Pembekal Pembaca RFID, Tag NFC & Kad di Malaysia | WYR",
  description: "Pembaca RFID, tag NFC, tag UHF dan kad RFID, stok sedia ada di KL. Harga seunit yang jelas, lebih rendah untuk kuantiti besar. Hantar ke seluruh Malaysia.",
};

export const MS_NOT_FOUND_TITLE = "Halaman tidak dijumpai · WYR Technology";

export const MS_CATEGORIES = {
  "readers-writers": {
    name: "Pembaca, Penulis & Pengimbas",
    title: "Pembaca RFID & Pembaca Kad NFC di Malaysia | WYR",
    description: "Pembaca RFID dan kad NFC USB di Malaysia: 125 kHz, 13.56 MHz dan UHF, termasuk ACR122U, serta pengimbas kod bar. Stok sedia ada, dihantar dari KL.",
    intro:
      "Pembaca RFID dan NFC yang disambungkan ke komputer melalui USB. Pilih yang sepadan dengan kad atau tag anda: 125 kHz untuk kad ID, 13.56 MHz untuk kad NFC dan IC (ACR122U juga boleh menulis), atau UHF untuk tag dan label UHF. Dengan kad atau tag yang sepadan, pembaca ini menjadi perkakasan bacaan untuk sistem RFID seperti kehadiran atau kiraan stok. Ada juga pembaca untuk MyKad dan kad cip sentuh, serta pengimbas kod bar.",
  },
  "nfc-tags": {
    name: "Tag & Pelekat NFC",
    title: "Tag NFC & Pelekat NFC NTAG213/215 di Malaysia | WYR",
    description: "Pelekat NFC NTAG213 dan NTAG215 yang boleh ditulis dengan telefon, serta tag syiling dan inlay 13.56 MHz. Stok sedia ada, dihantar dari Kuala Lumpur.",
    intro:
      "Pelekat NFC dengan cip NTAG213 atau NTAG215 boleh membuka pautan laman web, berkongsi maklumat Wi-Fi atau memberikan kad kenalan anda apabila disentuh dengan telefon. Anda boleh menulisnya sendiri dengan aplikasi NFC, dan menulisnya semula selagi tag belum dikunci. Untuk sistem akses dan kehadiran yang serasi, ada tag syiling 13.56 MHz dan inlay CUID/IC; pelekat NTAG tidak boleh digunakan sebagai kad akses pintu atau kondo.",
  },
  "uhf-rfid-tags": {
    name: "Tag RFID UHF",
    title: "Pembekal Tag & Label RFID UHF di Malaysia | WYR",
    description: "Tag RFID UHF di Malaysia: wet inlay 860–960 MHz, label lembut, tag cermin kenderaan dan tag anti-logam untuk stok, aset dan kenderaan. Dihantar dari KL.",
    intro:
      "Tag dan label RFID UHF untuk jalur 860–960 MHz, yang boleh dibaca dari jarak yang lebih jauh berbanding tag NFC. Pilih wet inlay berpelekat atau label lembut untuk stok dan aset, tag cermin hadapan untuk kenderaan, atau tag anti-logam untuk permukaan logam. Anda memerlukan pembaca UHF untuk membaca atau menulisnya, kerana telefon tidak boleh. Jika tidak pasti sama ada tag ini sesuai dengan pembaca atau sistem parkir anda, beli sedikit dahulu untuk diuji.",
  },
  "card-printers": {
    name: "Pencetak Kad & Bekalan",
    title: "Pencetak Kad HiTi & Reben YMCKO di Malaysia | WYR",
    description: "Pencetak kad ID HiTi CS-200e, reben warna YMCKO, reben resin hitam dan kad PVC putih kosong. Stok sedia ada di Malaysia, dihantar dari Kuala Lumpur.",
    intro:
      "HiTi CS-200e ialah pencetak warna satu sisi untuk kad ID PVC CR80 standard. Untuk pencetak ini, kami menjual reben warna YMCKO (sehingga 400 cetakan segulung), reben K resin hitam (sehingga 1,000 cetakan segulung) dan kad PVC putih kosong dalam kotak 100 keping. Kedua-dua reben sesuai untuk HiTi CS-200e dan CS-220e.",
  },
};

/** The other categories' names, for the category grid and product cards; their pages are in English. */
export const MS_CATEGORY_NAMES = {
  "rfid-cards": "Kad RFID & Key Fob",
  "review-social-nfc": "NFC Ulasan & Media Sosial",
  "gps-trackers": "Penjejak GPS",
  "smart-home": "Rumah Pintar & Rangkaian",
  others: "Gaya Hidup & Lain-lain",
};

// The ten products with a Bahasa Malaysia page: search title, line under the product name, search description
// (the price is put in front), and the page's description, highlights, specifications and questions.
export const MS_PRODUCTS = {
  "rfid-cuid-ic-wet-inlay-sticker-13-56mhz-proximity-contactless-tag-for-access": {
    title: "Pelekat RFID CUID / IC 13.56MHz untuk Akses | WYR",
    tagline: "Tag pelekat 13.56MHz untuk sistem akses dan kehadiran yang serasi",
    description: "Pelekat RFID 13.56MHz bersaiz 25mm: pilihan IC, CUID (UID boleh diubah) dan CUID anti-logam untuk akses dan kehadiran.",
    intro:
      "Pelekat wet inlay RFID 13.56MHz bersaiz 25mm untuk sistem kawalan akses, kehadiran, kad pekerja, keahlian dan program kesetiaan yang serasi. Pilih IC jika anda perlukan UID tetap, CUID jika UID perlu diubah, atau CUID anti-logam untuk ditampal pada permukaan logam.",
    highlights: [
      "IC: serasi dengan Classic 1K, UID tetap, pengesahan sektor dengan Key A / Key B",
      "CUID: Gen2 / DirectWrite, UID 4 bait boleh diubah (blok 0 boleh ditulis)",
      "CUID anti-logam: untuk permukaan logam",
      "Ciri sebenar cip boleh berbeza sedikit mengikut kelompok dan pembekal",
    ],
    specs: [
      ["Frekuensi", "13.56 MHz"],
      ["Piawaian", "ISO/IEC 14443 Type A"],
      ["Memori", "1 KB (16 sektor × 4 blok × 16 bait)"],
      ["Saiz", "25 mm"],
      ["Kitaran tulis (IC)", "Sehingga 200,000 kali"],
      ["Simpanan data", "Sehingga 10 tahun"],
    ],
    faqs: [
      { question: "Apakah perbezaan antara IC dan CUID?", answer: "IC mempunyai UID tetap. UID pada CUID boleh diubah (blok 0 boleh ditulis), jadi ia boleh digunakan untuk menyalin kad 13.56 MHz yang serasi." },
      { question: "Bolehkah ditampal pada logam?", answer: "Pilih CUID anti-logam untuk permukaan logam." },
    ],
  },
  "nfc-ntag-213-215-sticker-labels-13-56mhz-programmable-rfid-tag-for-name-card": {
    title: "Pelekat NFC NTAG213/215 untuk Kad Nama & Pautan | WYR",
    tagline: "Pelekat NFC boleh tulis untuk laman web dan kad nama digital",
    description: "Pelekat NFC 25mm dengan cip NTAG213, NTAG215 atau NTAG216. Tulis pautan laman web atau kad nama digital dengan telefon anda.",
    intro:
      "Pelekat NFC bulat berdiameter 25mm yang boleh anda tulis sendiri dengan aplikasi NFC, contohnya untuk membuka laman web atau berkongsi kad nama digital. Perbezaan antara NTAG213, NTAG215 dan NTAG216 hanyalah kapasiti memori.",
    highlights: [
      "NTAG213: 144 bait, NTAG215: 504 bait, NTAG216: 888 bait",
      "Sesuai untuk pautan laman web dan kad nama digital",
      "Boleh digunakan dengan mana-mana aplikasi penulisan NFC",
      "Tidak boleh digunakan untuk kunci pintu digital, kad akses kondo/apartmen atau EZ-Link",
    ],
    specs: [
      ["Cip", "NTAG213 / NTAG215 / NTAG216"],
      ["Protokol", "ISO14443A"],
      ["Frekuensi", "13.56 MHz"],
      ["Jarak baca/tulis", "1–5 cm"],
      ["Suhu operasi", "-20°C hingga 55°C"],
      ["Kitaran padam", "Lebih 100,000 kali"],
      ["Simpanan data", "Lebih 10 tahun"],
      ["Saiz", "Diameter 25 mm"],
    ],
    faqs: [
      { question: "Cip mana yang patut saya pilih?", answer: "Perbezaannya hanya memori: NTAG213 144 bait, NTAG215 504 bait, NTAG216 888 bait. Pautan laman web muat pada mana-mana satu." },
      { question: "Bolehkah digunakan sebagai kad akses kondo atau pintu?", answer: "Tidak. Ia tidak boleh digunakan untuk kunci pintu, kad akses kondo/apartmen atau EZ-Link." },
    ],
  },
  "uhf-rfid-flexible-electronic-tag-860-960mhz-soft-label-for-assets-inventory": {
    title: "Label RFID UHF 860–960MHz untuk Aset & Stok | WYR",
    tagline: "Label lembut dan wet inlay UHF untuk aset, inventori dan logistik",
    description: "Label RFID UHF 860–960MHz untuk aset, inventori dan logistik: wet inlay, tahan koyak, tahan cecair, kertas bersalut dan tag buku.",
    intro:
      "Label dan inlay RFID UHF berpelekat untuk menjejak aset, inventori, palet dan penghantaran. Banyak tag boleh dibaca serentak tanpa perlu dilihat terus oleh pembaca. Pilih jenis mengikut permukaan dan kegunaan, dan beli sedikit dahulu untuk diuji jika anda tidak pasti ia serasi dengan sistem anda.",
    highlights: [
      "Pilihan wet inlay, kertas bersalut, tahan koyak, tahan cecair, label rapuh dan tag buku",
      "Jarak bacaan sehingga kira-kira 12 m dalam keadaan baik, bergantung pada pembaca dan jenis tag",
      "Memerlukan pembaca UHF; telefon tidak boleh membaca tag UHF",
    ],
    specs: [
      ["Jenis", "Label dan inlay RFID UHF, berpelekat"],
      ["Frekuensi", "860–960 MHz"],
      ["Protokol", "ISO/IEC 18000-6C, EPC Gen2"],
      ["Jarak bacaan", "Sehingga kira-kira 12 m dalam keadaan baik"],
    ],
    faqs: [
      { question: "Tag mana yang patut saya pilih?", answer: "Bergantung pada permukaan dan kegunaan: tahan koyak, tahan cecair, label rapuh, tag buku atau kertas bersalut untuk dicetak. Hubungi kami dan kami akan bantu anda memilih." },
      { question: "Sejauh mana ia boleh dibaca?", answer: "Sehingga kira-kira 12 m dalam keadaan baik, bergantung pada pembaca dan jenis tag." },
    ],
  },
  "usb-rfid-card-reader-125khz-em4100-id-reader-plug-play-access-control-attendance": {
    title: "Pembaca Kad RFID USB 125kHz EM4100 | WYR",
    tagline: "Pembaca kad ID 125kHz USB untuk kawalan akses dan kehadiran",
    description: "Pembaca kad RFID USB 125kHz untuk kad EM4100 dan HID ProxCard. Pasang dan guna pada Windows dan Linux, tanpa pengaturcaraan.",
    intro:
      "Pembaca kad ID 125kHz yang disambungkan ke komputer melalui USB. Pasang dan terus guna: Windows memasang pemacu secara automatik dan tiada pengaturcaraan diperlukan. Nombor kad boleh dikeluarkan dalam format hex atau perpuluhan.",
    highlights: ["Membaca kad 125kHz EM4100 dan HID ProxCard", "Kuasa daripada port USB komputer", "Lampu LED kuasa dan bunyi buzzer terbina dalam", "Format keluaran hex atau perpuluhan boleh ditukar"],
    specs: [
      ["Frekuensi", "125 kHz (EM4100 ID, HID ProxCard)"],
      ["Antara muka", "USB 2.0/3.0"],
      ["Sistem", "Windows 2000, 2003, XP, Vista, 7, 8, 8.1, 10 dan Linux"],
      ["Keluaran", "Hex atau perpuluhan"],
      ["Warna", "Hitam"],
    ],
    faqs: [
      { question: "Bolehkah ia membaca kad IC 13.56MHz?", answer: "Tidak, ia hanya membaca kad 125kHz. Untuk kad IC 13.56MHz, pilih pembaca kad IC USB 13.56MHz kami." },
      { question: "Adakah ia membaca HID ProxCard?", answer: "Ya." },
    ],
  },
  "nfc-rfid-coin-tag-25mm-13-56mhz-ic-contactless-access-token-card": {
    title: "Tag Syiling NFC RFID 25mm 13.56MHz IC | WYR",
    tagline: "Token akses IC 13.56MHz berbentuk syiling",
    description: "Tag syiling IC 13.56MHz berdiameter 25mm untuk akses pintu, keahlian dan kehadiran yang serasi. PVC tahan lasak, mudah dibawa.",
    intro:
      "Kad IC 13.56MHz dalam bentuk syiling 25mm yang kecil dan mudah dibawa. Sesuai untuk sistem akses pintu, keahlian dan kehadiran RFID/NFC yang serasi, serta untuk membuat salinan atau kad sandaran yang dibenarkan.",
    highlights: ["Cip IC yang boleh disalin, untuk salinan yang dibenarkan sahaja", "Kecil dan ringan, berdiameter 25mm", "Diperbuat daripada PVC untuk kegunaan harian"],
    specs: [
      ["Cip", "IC"],
      ["Frekuensi", "13.56 MHz"],
      ["Memori", "8 Kbit, 16 sektor (dua kata laluan setiap sektor)"],
      ["Jarak bacaan", "2.5–15 cm, bergantung pada pembaca"],
      ["Kitaran baca/tulis", "Lebih 100,000 kali"],
      ["Simpanan data", "Sehingga 10 tahun"],
      ["Bahan", "PVC"],
      ["Saiz", "Diameter 25 mm"],
    ],
    faqs: [{ question: "Bolehkah ia disalin?", answer: "Ya, ini tag IC yang boleh disalin, untuk salinan dan kad sandaran yang dibenarkan pada sistem 13.56 MHz yang serasi." }],
  },
  "uhf-rfid-vehicle-windshield-inlay-monza-r6p-windshield-tag-for-fleet-access": {
    title: "Tag RFID UHF Kenderaan Impinj Monza R6P | WYR",
    tagline: "Pelekat UHF untuk cermin hadapan atau lampu hadapan kenderaan",
    description: "Pelekat RFID UHF Impinj Monza R6P untuk cermin atau lampu kenderaan. Untuk palang parkir jarak jauh dan akses armada yang serasi.",
    intro:
      "Pelekat RFID UHF dengan cip Impinj Monza R6P untuk kenderaan. Apabila pembaca jarak jauh mengesannya, palang parkir yang serasi dibuka tanpa perlu menunjukkan kad. Ia kalis air dan direka untuk ditampal pada lampu hadapan, tetapi boleh juga digunakan pada cermin hadapan.",
    highlights: [
      "Dikesan dari jarak sehingga kira-kira 11 m",
      "Kalis air, sesuai untuk lampu hadapan atau cermin hadapan",
      "Perlindungan anti-koyak: cip akan rosak jika pelekat ditanggalkan",
      "Untuk menyalin kad palang parkir UHF, anda memerlukan penulis UHF atau perkhidmatan salinan kad UHF kami",
    ],
    specs: [
      ["Cip", "Impinj Monza R6P"],
      ["Frekuensi", "915 MHz"],
      ["Protokol", "ISO 18000-6C"],
      ["Saiz", "98 × 22 mm"],
      ["Jarak bacaan", "Sehingga kira-kira 11 m"],
      ["Jenis", "Pelekat wet inlay"],
    ],
    faqs: [
      { question: "Bolehkah saya menyalin kad palang parkir kondo ke tag ini?", answer: "Boleh, jika kad anda jenis UHF. Anda memerlukan penulis UHF, atau gunakan perkhidmatan salinan kad UHF kami. Jika tidak pasti, hantar gambar kad anda melalui WhatsApp." },
      { question: "Bolehkah saya memindahkannya ke kereta lain?", answer: "Tidak, cip akan rosak apabila ditanggalkan. Jika mahu menggunakannya semula, lekatkan dengan pelekat lut sinar." },
    ],
  },
  "uhf-rfid-wet-inlay-9640-u8-chip-860-960mhz-adhesive-tag-for-inventory-assets": {
    title: "Wet Inlay RFID UHF 9640 Cip U8 860–960MHz | WYR",
    tagline: "Tag UHF berpelekat untuk inventori, aset dan kenderaan",
    description: "Wet inlay RFID UHF 9640 dengan cip U8, 860–960MHz, 98 × 12mm. Tag berpelekat kalis air untuk inventori, aset dan kenderaan.",
    intro:
      "Wet inlay RFID UHF dengan antena 9640 dan cip U8, berpelekat dan kalis air. Gunakannya untuk menanda inventori dan aset, atau pada lampu atau cermin hadapan kenderaan untuk sistem palang parkir UHF yang serasi.",
    highlights: [
      "Dikesan dari jarak sehingga kira-kira 11 m",
      "Kalis air dan berpelekat",
      "Perlindungan anti-koyak: cip akan rosak jika pelekat ditanggalkan",
      "Memerlukan pembaca atau penulis UHF; telefon tidak boleh membacanya",
    ],
    specs: [
      ["Antena", "9640"],
      ["Cip", "U8"],
      ["Frekuensi", "860–960 MHz (915 MHz)"],
      ["Protokol", "ISO 18000-6C"],
      ["Saiz", "98 × 12 mm"],
      ["Jarak bacaan", "Sehingga kira-kira 11 m"],
    ],
    faqs: [
      { question: "Bolehkah saya menyalin kad palang parkir kondo ke tag ini?", answer: "Boleh, jika kad anda jenis UHF. Anda memerlukan penulis UHF, atau gunakan perkhidmatan salinan kad UHF kami." },
      { question: "Bolehkah saya memindahkannya ke kereta lain?", answer: "Tidak, cip akan rosak apabila ditanggalkan." },
    ],
  },
  "nfc-ntag215-square-sticker-labels-13-56mhz-bigger-programmable-rfid-tag-for": {
    title: "Pelekat NFC NTAG215 Besar 80 × 50mm 13.56MHz | WYR",
    tagline: "Pelekat NFC bersaiz besar untuk poster, pembungkusan dan kad",
    description: "Pelekat NFC NTAG215 bersaiz besar 80 × 50mm, lebih mudah diimbas. Untuk pautan, kad nama digital, WiFi dan poster pintar.",
    intro:
      "Pelekat NFC NTAG215 dengan saiz besar 80 × 50mm, jadi lebih mudah diimbas dan sesuai ditampal di tempat yang mudah dilihat seperti poster dan pembungkusan. Tulis kandungannya dengan mana-mana aplikasi penulisan NFC daripada App Store atau Play Store.",
    highlights: [
      "Untuk pautan laman web, kad nama digital, maklumat WiFi dan media sosial",
      "Sesuai untuk poster pintar dan label produk",
      "504 bait memori boleh guna",
      "Tidak boleh digunakan untuk kunci pintu digital, kad akses kondo/apartmen atau kad pengangkutan (EZ-Link)",
    ],
    specs: [
      ["Cip", "NTAG215"],
      ["Protokol", "ISO14443A"],
      ["Frekuensi", "13.56 MHz"],
      ["Jarak baca/tulis", "1–5 cm"],
      ["Kitaran padam", "Lebih 100,000 kali"],
      ["Simpanan data", "Lebih 10 tahun"],
      ["Suhu operasi", "-20°C hingga 55°C"],
      ["Saiz", "80 × 50 mm"],
    ],
    faqs: [
      { question: "Bolehkah digunakan sebagai kad akses kondo atau pintu?", answer: "Tidak. Ia tidak boleh digunakan untuk kunci pintu digital, kad akses kondo/apartmen atau kad EZ-Link/pengangkutan." },
      { question: "Apa yang boleh saya simpan?", answer: "Pautan, kad nama digital, maklumat WiFi dan halaman media sosial: 504 bait memori boleh guna." },
    ],
  },
  "nfc-ntag-213-215-tag-sticker-with-nfc-logo-programmable-chip-compatible-with": {
    title: "Pelekat Tag NFC NTAG213/215 dengan Logo NFC | WYR",
    tagline: "Pelekat NFC 25mm berlogo NFC yang boleh ditulis semula",
    description: "Pelekat NFC 25mm berlogo NFC, cip NTAG213 atau NTAG215. Boleh ditulis semula dan dikunci. Untuk telefon Android dan iPhone.",
    intro:
      "Pelekat NFC 25mm dengan logo NFC, supaya orang tahu di mana hendak menyentuh telefon mereka. Simpan pautan, teks, maklumat WiFi, kenalan atau pautan aplikasi, dan kemas kini bila-bila masa. Tampalkannya pada kad perniagaan, meja, poster atau pembungkusan produk.",
    highlights: [
      "Boleh ditulis dan ditulis semula berkali-kali dengan aplikasi NFC",
      "Boleh dikunci sebagai baca sahaja; selepas dikunci, ia tidak boleh diubah atau ditetapkan semula",
      "Serasi dengan kebanyakan telefon Android dan iPhone yang menyokong NFC",
      "Jangan tampal terus pada logam; gunakan tag NFC anti-logam untuk permukaan logam",
    ],
    specs: [
      ["Cip", "NTAG213 / NTAG215"],
      ["Saiz", "Diameter 25 mm (1 inci)"],
      ["Bahan", "PET, licin dan berkilat"],
      ["Fungsi", "Baca, tulis, tulis semula, kunci"],
      ["Belakang", "Berpelekat"],
    ],
    faqs: [
      { question: "Apakah perbezaan antara NTAG213 dan NTAG215?", answer: "Kedua-duanya cip NFC boleh tulis untuk URL, teks, maklumat WiFi, kenalan dan pautan aplikasi. NTAG215 mempunyai memori lebih besar daripada NTAG213." },
      { question: "Bolehkah saya menulis semula tag ini?", answer: "Boleh, berkali-kali dengan aplikasi NFC. Selepas dikunci sebagai baca sahaja, ia tidak boleh diubah atau ditetapkan semula." },
    ],
  },
  "wyr-technology-usb-mykad-mykid-reader-windows-software-visitor-check-in-vms": {
    title: "Pembaca MyKad & MyKid USB + Perisian Windows | WYR",
    tagline: "Pembaca kad pengenalan USB dengan perisian daftar masuk pelawat",
    description: "Pembaca MyKad & MyKid USB dengan perisian Windows: daftar masuk pelawat, simpan ke Excel dan hantar data ke sistem POS.",
    intro:
      "Percepatkan pendaftaran dan daftar masuk tanpa banyak menaip. Pembaca USB ini membaca MyKad (termasuk generasi baharu) dan MyKid, dan disertakan perisian Windows (v1.38) untuk membaca maklumat pemegang kad, mengurus pelawat, menyimpan rekod ke Excel dan menghantar data ke sistem yang sudah anda gunakan. Sesuai untuk kaunter penyambut tetamu, pejabat, klinik, POS runcit dan kaunter pendaftaran.",
    highlights: [
      "Membaca nama, nombor IC, tarikh lahir, jantina, kewarganegaraan, alamat dan gambar (jika ada)",
      "Pengurusan pelawat: daftar masuk/keluar, tujuan, syarikat, kenderaan, nombor telefon dan nota",
      "Simpan ke Excel, fail teks, MSSQL atau MySQL",
      "Sejarah boleh dicari mengikut nama, IC atau nombor telefon",
      "Pautan percuma ke sistem lain tanpa pengaturcaraan",
      "Tidak mengesahkan kad dengan pangkalan data kerajaan; rekod disimpan pada komputer anda",
    ],
    specs: [
      ["Kad", "MyKad (termasuk generasi baharu) dan MyKid"],
      ["Perisian", "Windows, versi 1.38, perlu diaktifkan"],
      ["Keperluan", "Komputer Windows dengan port USB kosong"],
      ["Integrasi yang diketahui", "APlus POS, XPOS POS, UBS Sage, MYOB, IRS POS, AutoCount POS, sistem pergigian"],
      ["Dalam kotak", "1 × pembaca MyKad / MyKid USB, perisian Windows, pautan percuma ke sistem lain"],
    ],
    faqs: [
      { question: "Adakah ia berfungsi dengan MyKad baharu?", answer: "Ya, ia membaca MyKad generasi baharu dan juga MyKid." },
      { question: "Bolehkah ia menghantar data ke sistem POS atau perakaunan saya?", answer: "Boleh, tanpa pengaturcaraan. Ia diketahui berfungsi dengan APlus POS, XPOS, UBS Sage, MYOB, IRS POS, AutoCount POS dan sistem pergigian." },
      { question: "Adakah ia menyemak IC dengan kerajaan?", answer: "Tidak. Ia membaca kad dan menyimpan rekod pada komputer anda; ia tidak mengesahkan dengan pangkalan data kerajaan." },
    ],
  },
};

/** Search description of a Bahasa Malaysia product page, with today's lowest price in front. */
export function msProductDescription(slug, minPrice) {
  const price = minPrice != null ? `Dari RM${minPrice.toFixed(2)}. ` : "";
  return `${price}${MS_PRODUCTS[slug].description}`;
}

/** Interface text. The key is the English text in the component (see i18n.js); {names} are filled in. */
export const MS_UI = {
  // Header and footer
  Home: "Utama",
  Shop: "Kedai",
  "About Us": "Tentang",
  "Contact Us": "Hubungi",
  "Track Order": "Jejak Pesanan",
  Main: "Utama",
  Mobile: "Mudah alih",
  Cart: "Troli",
  "Cart, {n} item": "Troli, {n} item",
  "Cart, {n} items": "Troli, {n} item",
  "My account": "Akaun saya",
  Account: "Akaun",
  "Log in": "Log masuk",
  "Search products": "Cari produk",
  "Search NTAG215, ACR122U…": "Cari NTAG215, ACR122U…",
  "Open menu": "Buka menu",
  "Close menu": "Tutup menu",
  "WYR Technology home": "Laman utama WYR Technology",
  "WYR logo": "Logo WYR",
  Language: "Bahasa",
  "NFC tags, RFID cards and readers. Ready stock, shipped from Kuala Lumpur.": "Tag NFC, kad RFID dan pembaca. Stok sedia ada, dihantar dari Kuala Lumpur.",
  "Secure payment by FPX online banking through ToyyibPay.": "Pembayaran selamat melalui perbankan dalam talian FPX di ToyyibPay.",
  "All products": "Semua produk",
  "NFC tags & stickers": "Tag & pelekat NFC",
  "RFID cards & key fobs": "Kad RFID & key fob",
  "Readers & writers": "Pembaca & penulis",
  "E-ink card image converter": "Penukar imej kad e-ink",
  "Trading Tools": "Alat Dagangan MetaTrader",
  Company: "Syarikat",
  "About us": "Tentang kami",
  "Contact us": "Hubungi kami",
  "Shopee store": "Kedai Shopee",
  "Customer care": "Khidmat pelanggan",
  "Track order": "Jejak pesanan",
  "Shipping policy": "Polisi penghantaran",
  "Returns & refunds": "Pemulangan & bayaran balik",
  "Privacy policy": "Dasar privasi",
  "Terms & conditions": "Terma & syarat",
  "Talk to us": "Hubungi kami",
  "WhatsApp us": "WhatsApp kami",
  "Contact options": "Cara menghubungi kami",
  "Hi WYR Technology, I have a question.": "Hai WYR Technology, saya ada soalan.",

  // Announcement bar
  "Free shipping": "Penghantaran percuma",
  "on orders {amount} and above": "untuk pesanan {amount} dan ke atas",
  "Shop now": "Beli sekarang",
  "New here? Use code": "Baru di sini? Guna kod",
  for: "untuk",
  "Ready stock": "Stok sedia ada",
  ", dispatched the next working day": ", dihantar pada hari bekerja berikutnya",
  "flat {amount} delivery": "penghantaran kadar tetap {amount}",

  // Home page
  "Best sellers": "Paling laris",
  "NFC · RFID · UHF supplier in Malaysia": "Pembekal NFC · RFID · UHF di Malaysia",
  "NFC tags, RFID cards & readers,": "Tag NFC, kad RFID & pembaca,",
  "in stock in Kuala Lumpur": "stok sedia ada di Kuala Lumpur",
  "NTAG stickers, access cards, key fobs, UHF labels and USB readers. Clear prices per piece, and lower prices for bigger quantities.":
    "Pelekat NTAG, kad akses, key fob, label UHF dan pembaca USB. Harga seunit yang jelas, dan lebih rendah untuk kuantiti yang lebih besar.",
  "Shop all products": "Lihat semua produk",
  "Get a bulk quote": "Dapatkan sebut harga pukal",
  "Ready stock in KL": "Stok sedia ada di KL",
  "Genuine NXP chips": "Cip NXP tulen",
  "Ships to all of Malaysia": "Hantar ke seluruh Malaysia",
  "Anywhere in Malaysia, Sabah and Sarawak included": "Ke mana-mana di Malaysia, termasuk Sabah dan Sarawak",
  "Free shipping from {amount}": "Penghantaran percuma dari {amount}",
  "Ships nationwide": "Hantar ke seluruh negara",
  "Same-day dispatch": "Dihantar hari yang sama",
  "For orders paid before {hour} on a working day": "Untuk pesanan yang dibayar sebelum {hour} pada hari bekerja",
  "Secure FPX payment": "Pembayaran FPX selamat",
  "Pay by online banking through ToyyibPay": "Bayar melalui perbankan dalam talian di ToyyibPay",
  "{days}-day returns": "Pemulangan {days} hari",
  "If an item is faulty or not what you ordered": "Jika barang rosak atau bukan yang anda pesan",
  "Registered company": "Syarikat berdaftar",
  "SSM no. {no}": "No. SSM {no}",
  "Why you can order with confidence": "Sebab anda boleh membeli dengan yakin",
  "More products customers buy most": "Lagi produk yang paling banyak dibeli",
  "View all": "Lihat semua",
  "Shop by need": "Beli mengikut keperluan",
  "What do you need it for?": "Untuk apa anda memerlukannya?",
  "Restaurants & retail": "Restoran & runcit",
  "Tap-to-review standees that send customers straight to your Google review page.": "Paparan sentuh yang membawa pelanggan terus ke halaman ulasan Google anda.",
  "Offices & condos": "Pejabat & kondo",
  "RFID access cards and key fobs for doors, lifts, lockers and attendance.": "Kad akses RFID dan key fob untuk pintu, lif, loker dan kehadiran.",
  "Events & marketing": "Acara & pemasaran",
  "NFC stickers and cards that open a link, menu, Wi-Fi login or social profile.": "Pelekat dan kad NFC yang membuka pautan, menu, log masuk Wi-Fi atau profil media sosial.",
  "Warehouses & assets": "Gudang & aset",
  "UHF RFID labels and readers for stock counts and asset tracking.": "Label dan pembaca RFID UHF untuk kiraan stok dan penjejakan aset.",
  Browse: "Lihat",
  Categories: "Kategori",
  "Shop by category": "Beli mengikut kategori",
  "{n} products": "{n} produk",
  "{n} product": "{n} produk",
  "Why WYR": "Kenapa WYR",
  "Local stock, real support": "Stok tempatan, sokongan sebenar",
  "Popular chips and readers are on the shelf, not ordered in after you pay.": "Cip dan pembaca popular sudah ada dalam stok, bukan dipesan selepas anda membayar.",
  "Tested chips": "Cip yang diuji",
  "Genuine NXP NTAG, MIFARE and Impinj inlays.": "Inlay NXP NTAG, MIFARE dan Impinj tulen.",
  "Help programming": "Bantuan pengaturcaraan",
  "Not sure which chip? We'll point you to the right one.": "Tidak pasti cip yang mana? Kami bantu anda memilih yang sesuai.",
  "Invoice for your company": "Invois untuk syarikat anda",
  "Buying for a business? Ask us and we'll issue an official invoice for your order.": "Membeli untuk perniagaan? Maklumkan kepada kami dan kami akan mengeluarkan invois rasmi untuk pesanan anda.",
  Questions: "Soalan",
  "Common questions about NFC, RFID and ordering": "Soalan lazim tentang NFC, RFID dan pesanan",
  "Buying {n}+ pieces for your business?": "Membeli {n}+ unit untuk perniagaan anda?",
  "Tell us the chip, quantity and any printing or encoding you need. We'll reply with bulk pricing and lead time.":
    "Beritahu kami cip, kuantiti dan sebarang cetakan atau pengekodan yang anda perlukan. Kami akan membalas dengan harga pukal dan tempoh siap.",
  "Other ways to reach us": "Cara lain menghubungi kami",
  "Hi WYR Technology, I'd like a bulk quote for: ": "Hai WYR Technology, saya ingin mendapatkan sebut harga pukal untuk: ",

  // Home page questions (lib/faq.js)
  "What is the difference between NFC and RFID?": "Apakah perbezaan antara NFC dan RFID?",
  "RFID is the general name for tags that are read by radio. NFC is one type of RFID, working at 13.56 MHz over a few centimetres, and it's the type phones can read. Choose NFC when people will tap with a phone, 125 kHz or 13.56 MHz RFID cards for door access, and UHF RFID to read many items from metres away.":
    "RFID ialah nama umum bagi tag yang dibaca melalui gelombang radio. NFC ialah sejenis RFID yang berfungsi pada 13.56 MHz dalam jarak beberapa sentimeter, dan inilah jenis yang boleh dibaca oleh telefon. Pilih NFC jika tag akan disentuh dengan telefon, kad RFID 125 kHz atau 13.56 MHz untuk akses pintu, dan RFID UHF untuk membaca banyak barang dari jarak beberapa meter.",
  "Which NFC tag should I buy: NTAG213, NTAG215 or NTAG216?": "Tag NFC mana yang patut saya beli: NTAG213, NTAG215 atau NTAG216?",
  "The difference is memory: NTAG213 holds 144 bytes, NTAG215 holds 504 bytes and NTAG216 holds 888 bytes. NTAG213 is enough for a website link or a Google review page. Choose NTAG215 or NTAG216 for longer content, such as a contact card with several details.":
    "Perbezaannya ialah memori: NTAG213 menyimpan 144 bait, NTAG215 menyimpan 504 bait dan NTAG216 menyimpan 888 bait. NTAG213 sudah mencukupi untuk pautan laman web atau halaman ulasan Google. Pilih NTAG215 atau NTAG216 untuk kandungan yang lebih panjang, seperti kad kenalan dengan banyak maklumat.",
  "Can my phone read NFC tags?": "Bolehkah telefon saya membaca tag NFC?",
  "Most likely. iPhone XS, XR and newer read NFC tags without opening an app, and iPhone 7, 8 and X can read them with an app. Most Android phones with NFC read tags too, as long as NFC is switched on in the settings.":
    "Kemungkinan besar boleh. iPhone XS, XR dan lebih baharu membaca tag NFC tanpa membuka aplikasi, manakala iPhone 7, 8 dan X boleh membacanya dengan aplikasi. Kebanyakan telefon Android yang mempunyai NFC juga boleh membaca tag, asalkan NFC dihidupkan dalam tetapan.",
  "How much is shipping within Malaysia?": "Berapakah kos penghantaran dalam Malaysia?",
  "Shipping is a flat {west} per order anywhere in Malaysia, Sabah and Sarawak included.": "Kos penghantaran ialah kadar tetap {west} setiap pesanan ke mana-mana di Malaysia, termasuk Sabah dan Sarawak.",
  "Shipping is {west} per order to Peninsular Malaysia and {east} to Sabah, Sarawak and Labuan.": "Kos penghantaran ialah {west} setiap pesanan ke Semenanjung Malaysia dan {east} ke Sabah, Sarawak dan Labuan.",
  "Orders of {amount} or more ship free.": "Pesanan {amount} atau lebih dihantar percuma.",
  "The exact fee is shown at checkout before you pay.": "Kos sebenar dipaparkan semasa checkout sebelum anda membayar.",
  "How fast will I receive my order?": "Berapa cepat saya akan menerima pesanan saya?",
  "Orders paid before {hour} on a working day leave Kuala Lumpur the same day. The courier then usually takes {west} to Peninsular Malaysia and {east} to Sabah, Sarawak and Labuan.":
    "Pesanan yang dibayar sebelum {hour} pada hari bekerja dihantar keluar dari Kuala Lumpur pada hari yang sama. Kurier kemudiannya biasanya mengambil masa {west} ke Semenanjung Malaysia dan {east} ke Sabah, Sarawak dan Labuan.",
  "Can I get bulk pricing or a company invoice?": "Bolehkah saya mendapatkan harga pukal atau invois syarikat?",
  "Yes. Where a product has quantity prices, they're listed on its page. For {n} pieces or more, or for custom printing and encoding, message us on WhatsApp for a quote. If you're buying for a business, ask us and we'll issue an official invoice for your order.":
    "Boleh. Jika sesuatu produk mempunyai harga mengikut kuantiti, harga itu disenaraikan pada halamannya. Untuk {n} unit atau lebih, atau untuk cetakan dan pengekodan khas, hubungi kami melalui WhatsApp untuk sebut harga. Jika anda membeli untuk perniagaan, maklumkan kepada kami dan kami akan mengeluarkan invois rasmi untuk pesanan anda.",
  midnight: "tengah malam",
  "12 noon": "12 tengah hari",
  "{n} working day": "{n} hari bekerja",
  "{n} working days": "{n} hari bekerja",
  "{min} to {max} working days": "{min} hingga {max} hari bekerja",

  // Product cards and category pages
  "Out of stock": "Stok habis",
  "from ": "dari ",
  "{n} options": "{n} pilihan",
  "{n} sold": "{n} terjual",
  "Filter by category": "Tapis mengikut kategori",
  "See all {n} products in English": "Lihat kesemua {n} produk dalam bahasa Inggeris",
  "Something went wrong": "Ada masalah berlaku",
  "We couldn't load this right now. Please try again.": "Kami tidak dapat memuatkannya sekarang. Sila cuba lagi.",
  "Try again": "Cuba lagi",
  "Page not found": "Halaman tidak dijumpai",
  "The page you're looking for doesn't exist or the product is no longer listed.": "Halaman yang anda cari tidak wujud atau produk ini tidak lagi disenaraikan.",
  "Browse products": "Lihat produk",

  // Product page
  Breadcrumb: "Laluan halaman",
  Products: "Produk",
  "Show photo {n}": "Tunjukkan gambar {n}",
  "{name}, photo {n}": "{name}, gambar {n}",
  "Virtual product · delivered by email": "Produk digital · dihantar melalui e-mel",
  "Shipping: {amount} flat rate anywhere in Malaysia": "Penghantaran: kadar tetap {amount} ke seluruh Malaysia",
  "Shipping: {west} West Malaysia / {east} East Malaysia": "Penghantaran: {west} Semenanjung / {east} Sabah & Sarawak",
  "free from {amount}": "percuma dari {amount}",
  "Ships the same working day if paid before {hour}": "Dihantar pada hari bekerja yang sama jika dibayar sebelum {hour}",
  "for faulty or wrong items": "untuk barang rosak atau tersilap",
  Option: "Pilihan",
  Description: "Penerangan",
  "Questions about this product": "Soalan tentang produk ini",
  "More in {category}": "Lagi dalam {category}",
  "this category": "kategori ini",
  "Choose an option to add it to your cart.": "Pilih satu pilihan untuk ditambah ke troli.",
  "Quantity (pieces)": "Kuantiti (unit)",
  "{n} pc": "{n} unit",
  "{n} pcs": "{n} unit",
  "{price}/pc · Save {pct}%": "{price}/unit · Jimat {pct}%",
  "Min. {n} pcs": "Min. {n} unit",
  "Decrease quantity": "Kurangkan kuantiti",
  "Increase quantity": "Tambah kuantiti",
  Quantity: "Kuantiti",
  "Add to cart": "Tambah ke troli",
  "/ pc": "/ unit",
  "You save {pct}%": "Anda jimat {pct}%",
  Total: "Jumlah",
  "Buy {n}, save {pct}%": "Beli {n}, jimat {pct}%",
  "Priced together with the {n} already in your cart.": "Harga dikira bersama {n} unit yang sudah ada dalam troli anda.",
  "You already have all {n} available in your cart.": "Kesemua {n} unit yang ada sudah berada dalam troli anda.",
  "Added {n} to your cart.": "{n} unit ditambah ke troli anda.",
  "View cart ({n})": "Lihat troli ({n})",
  "Price per piece": "Harga seunit",
  "You save": "Anda jimat",
  "Bulk / business quote": "Sebut harga pukal / perniagaan",
  "{label}: contact us": "{label}: hubungi kami",
  "{label} on WhatsApp": "{label} di WhatsApp",
  "Hi WYR, I'd like a bulk quote for {qty}+ pcs of {item}.": "Hai WYR, saya ingin mendapatkan sebut harga pukal untuk {qty}+ unit {item}.",
  "Buying {n} or more?": "Membeli {n} atau lebih?",
  "Get a bulk / business quote on WhatsApp.": "Dapatkan sebut harga pukal / perniagaan di WhatsApp.",
  "as low as {price} / pc for {n}+": "serendah {price} / unit untuk {n}+",
  "Out of stock here, check the marketplaces": "Stok habis di sini, semak di Shopee atau Lazada",
  "Only {n} left": "Tinggal {n} sahaja",
  "In stock": "Ada stok",
  "Also on marketplaces": "Juga di marketplace",
  "Also on {platforms}": "Juga di {platforms}",
  "Same products as our Shopee/Lazada shop.": "Produk yang sama seperti di kedai Shopee/Lazada kami.",
  "Buy direct: first order use code": "Beli terus: untuk pesanan pertama, guna kod",
  Specifications: "Spesifikasi",
  "Read the full description in English": "Baca penerangan penuh dalam bahasa Inggeris",

  // Bulk order card
  "Bulk / business order? Talk to the seller directly": "Pesanan pukal / perniagaan? Hubungi penjual terus",
  "Ordering for an office, event, project or reseller? Message us directly for stock availability, formal quotations and custom encoding.":
    "Memesan untuk pejabat, acara, projek atau jualan semula? Hubungi kami terus untuk semakan stok, sebut harga rasmi dan pengekodan khas.",
  "WhatsApp the seller": "WhatsApp penjual",
  "Send bulk enquiry": "Hantar pertanyaan pukal",
  "Hi WYR Technology, I'm enquiring about a bulk / business order for: {item}. Could we discuss quantity and availability?":
    "Hai WYR Technology, saya ingin bertanya tentang pesanan pukal / perniagaan untuk: {item}. Boleh kita bincangkan kuantiti dan stok yang ada?",
  "Hi WYR Technology, I'm enquiring about a bulk / business order. Could we discuss quantity and availability?":
    "Hai WYR Technology, saya ingin bertanya tentang pesanan pukal / perniagaan. Boleh kita bincangkan kuantiti dan stok yang ada?",
};
