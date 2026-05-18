import express from "express";
import cors from "cors";
import osmtogeojson from "osmtogeojson";

export const app = express();
app.use(cors());
app.use(express.json());

// In-memory cache for district data to respect Overpass API limits
const districtCache = new Map<string, { timestamp: number, data: any }>();
const CACHE_TTL = 1000 * 60 * 60; // 1 hour

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

const typeMap: Record<string, string> = {
  // Shops
  'supermarket': 'Супермаркет', 'convenience': 'Продукты', 'clothes': 'Магазин одежды',
  'bakery': 'Пекарня', 'shoes': 'Обувной магазин', 'kiosk': 'Киоск', 'doityourself': 'Стройматериалы',
  'butcher': 'Мясной магазин', 'furniture': 'Мебельный магазин', 'jewelry': 'Ювелирный магазин', 
  'electronics': 'Магазин электроники', 'sports': 'Спортивный магазин', 'pet': 'Зоомагазин',
  'florist': 'Цветочный магазин', 'hardware': 'Хозяйственный магазин', 'alcohol': 'Алкогольный магазин',
  'books': 'Книжный магазин', 'mall': 'ТЦ', 'gifts': 'Подарки', 'car_parts': 'Автозапчасти',
  'beauty': 'Косметика', 'mobile_phone': 'Салон связи', 'bicycle': 'Веломагазин', 'toys': 'Игрушки',
  'second_hand': 'Секонд-хенд', 'optician': 'Оптика', 'outdoor': 'Отдых', 'stationery': 'Канцтовары',
  'parcel_locker': 'Постамат', 'outpost': 'Пункт выдачи', 'pickup': 'Заказ',
  
  // Amenities
  'restaurant': 'Ресторан', 'cafe': 'Кафе', 'fast_food': 'Фаст-фуд', 'bar': 'Бар', 'pub': 'Паб',
  'pharmacy': 'Аптека', 'hospital': 'Больница', 'clinic': 'Поликлиника', 'dentist': 'Стоматология',
  'bank': 'Банк', 'atm': 'Банкомат',
  'cinema': 'Кинотеатр', 'theatre': 'Театр', 'kindergarten': 'Детский сад', 'school': 'Школа',
  'university': 'ВУЗ', 'college': 'Колледж', 'marketplace': 'Рынок', 'car_wash': 'Автомойка',
  'car_repair': 'Автосервис', 'fuel': 'АЗС', 'parking': 'Парковка',
  'gym': 'Тренажерный зал', 'fitness_centre': 'Фитнес', 'swimming_pool': 'Бассейн',
  'ice_rink': 'Каток', 'sports_centre': 'Спорткомплекс', 'pitch': 'Спортивная площадка',
  'hairdresser': 'Парикмахерская', 'beauty_salon': 'Салон красоты', 'massage': 'Массаж',
  'spa': 'Спа-салон', 'laundry': 'Прачечная', 'dry_cleaning': 'Химчистка',
  'post_office': 'Почта', 'library': 'Библиотека',
  
  // Offices & Others
  'company': 'Офис', 'estate_agent': 'Недвижимость', 'insurance': 'Страхование',
  'lawyer': 'Юридические услуги', 'travel_agent': 'Турагентство', 'architect': 'Архитектурное бюро',
  'it': 'IT-компания', 'telecommunication': 'Телеком', 'coworking': 'Коворкинг',
  'office': 'Офис', 'newspaper': 'Издательство', 'employment_agency': 'Кадровое агентство',
  'advertising_agency': 'Рекламное агентство', 'tax_advisor': 'Налоговый консультант',
  'notary': 'Нотариус', 'service': 'Сервис',
  'commercial': 'Коммерция', 'industrial': 'Промзона', 'warehouse': 'Склад',
  'studio': 'Студия', 'photo_studio': 'Фотостудия', 'video_production': 'Видеостудия',
  
  // Craft
  'electrician': 'Электрик', 'plumber': 'Сантехник', 'carpenter': 'Плотник', 'painter': 'Маляр',
  'tailor': 'Ателье', 'shoemaker': 'Ремонт обуви', 'key_cutter': 'Изготовление ключей',
  'watchmaker': 'Ремонт часов', 'jeweller': 'Ювелир', 'pottery': 'Гончарная мастерская',
  'cleaning': 'Клининг', 'metal_construction': 'Металлоконструкции',
  
  // Leisure & Tourism
  'park': 'Парк', 'playground': 'Детская площадка', 'museum': 'Музей', 'gallery': 'Галерея', 'hotel': 'Отель',
  'hostel': 'Хостел', 'motel': 'Мотель', 'guest_house': 'Гостевой дом', 'tourism': 'Туризм',
  'theme_park': 'Парк аттракционов', 'zoo': 'Зоопарк', 'water_park': 'Аквапарк',
  
  // Social & Gov
  'government': 'Госучреждение', 'townhall': 'Администрация', 'police': 'Полиция', 
  'court': 'Суд', 'veterinary': 'Ветклиника', 'religion': 'Храм', 'community_centre': 'ДЦ', 
  'social_facility': 'Соцслужба', 'foundation': 'Фонд', 'association': 'Ассоциация', 
  'ngo': 'НКО', 'club': 'Клуб'
};

const districtsList = [
  'Академический район', 'Алексеевский район', 'Алтуфьевский район', 'Бабушкинский район',
  'Басманный район', 'Бескудниковский район', 'Бутырский район', 'Войковский район',
  'Головинский район', 'Даниловский район', 'Дмитровский район', 'Донской район',
  'Красносельский район', 'Лосиноостровский район', 'Мещанский район', 'Можайский район',
  'Нижегородский район', 'Останкинский район', 'Пресненский район',
  'Рязанский район', 'Савёловский район', 'Таганский район', 'Тверской район',
  'Тимирязевский район', 'Хорошёвский район', 'Южнопортовый район', 'Ярославский район',
  'район Арбат', 'район Аэропорт', 'район Беговой', 'район Бибирево',
  'район Бирюлёво Восточное', 'район Бирюлёво Западное', 'район Богородское', 'район Братеево',
  'район Вешняки', 'район Восточное Дегунино', 'район Восточное Измайлово',
  'район Выхино-Жулебино', 'район Гагаринский', 'район Гольяново', 'район Дорогомилово',
  'район Замоскворечье', 'район Западное Дегунино', 'район Зюзино', 'район Зябликово',
  'район Ивановское', 'район Измайлово', 'район Капотня', 'район Коньково',
  'район Коптево', 'район Косино-Ухтомский', 'район Котловка', 'район Крылатское',
  'район Кузьминки', 'район Кунцево', 'район Куркино',
  'район Левобережный', 'район Лефортово', 'район Лианозово', 'район Люблино',
  'район Марфино', 'район Марьина Роща', 'район Марьино',
  'район Метрогородок', 'район Митино', 'район Москворечье-Сабурово', 'район Нагатино-Садовники',
  'район Нагатинский Затон', 'район Нагорный', 'район Некрасовка',
  'район Ново-Переделкино', 'район Новокосино', 'район Обручевский', 'район Орехово-Борисово Северное',
  'район Орехово-Борисово Южное', 'район Очаково-Матвеевское', 'район Перово', 'район Печатники',
  'район Покровское-Стрешнево', 'район Преображенское', 'район Проспект Вернадского', 'район Раменки',
  'район Ростокино', 'район Свиблово', 'район Северное Бутово',
  'район Северное Измайлово', 'район Северное Медведково', 'район Северное Тушино', 'район Северный',
  'район Сокол', 'район Сокольники', 'район Солнцево',
  'район Строгино', 'район Текстильщики', 'район Тёплый Стан',
  'район Тропарёво-Никулино', 'район Филевский Парк', 'район Фили-Давыдково', 'район Хамовники',
  'район Ховрино', 'район Хорошёво-Мнёвники', 'район Царицыно', 'район Черёмушки',
  'район Чертаново Северное', 'район Чертаново Центральное', 'район Чертаново Южное', 'район Щукино',
  'район Южное Бутово', 'район Южное Медведково', 'район Южное Тушино', 'район Якиманка',
  'район Ясенево'
];

async function fetchDistrictData(district: string) {
  // Check cache
  const cached = districtCache.get(district);
  if (cached && (Date.now() - cached.timestamp < CACHE_TTL)) {
    console.log(`Serving ${district} from cache`);
    return cached.data;
  }

  console.log(`Searching for district: ${district}`);
  
  // Try multiple Overpass mirrors for reliability
  const mirrors = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.be/api/interpreter"
  ];

  let osmData = null;
  let lastError = null;

  // We try to find the area more reliably in Moscow
  const query = `
    [out:json][timeout:180];
    area["name"="${district}"]["admin_level"~"8|9"]->.searchArea;
    (
      nwr["shop"](area.searchArea);
      nwr["amenity"](area.searchArea);
      nwr["office"](area.searchArea);
      nwr["healthcare"](area.searchArea);
      nwr["craft"](area.searchArea);
      nwr["leisure"](area.searchArea);
      nwr["tourism"](area.searchArea);
      nwr["industry"](area.searchArea);
      nwr["emergency"](area.searchArea);
      nwr["social_facility"](area.searchArea);
      nwr["government"](area.searchArea);
      nwr["club"](area.searchArea);
      nwr["foundation"](area.searchArea);
      nwr["ngo"](area.searchArea);
      nwr["association"](area.searchArea);
      nwr["office"](area.searchArea);
      nwr["company"](area.searchArea);
      nwr["brand"](area.searchArea);
      nwr["operator"](area.searchArea);
      nwr["public_transport"="station"](area.searchArea);
      nwr["building"~"commercial|retail|office|industrial"](area.searchArea);
    );
    out center;
    rel["name"="${district}"]["admin_level"~"8|9"];
    out geom;
  `;

  for (const mirror of mirrors) {
    try {
      console.log(`Trying mirror: ${mirror}`);
      const response = await fetch(mirror, {
        method: "POST",
        body: "data=" + encodeURIComponent(query),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "BusinessRadarMSK/1.1 (Contact: startinweb24@gmail.com)"
        }
      });

      if (response.ok) {
        osmData = await response.json();
        if (osmData && osmData.elements && osmData.elements.length > 0) {
           console.log(`Success from ${mirror}. Found ${osmData.elements.length} elements.`);
           break; 
        }
      } else {
        console.warn(`Mirror ${mirror} returned ${response.status}`);
      }
    } catch (e) {
      console.warn(`Mirror ${mirror} failed:`, e);
      lastError = e;
    }
  }

  if (!osmData || !osmData.elements) {
      throw lastError || new Error("Failed to fetch data from all Overpass mirrors");
  }

  let geojsonData = null;
  try {
      geojsonData = osmtogeojson(osmData);
  } catch (e) {
      console.error("GeoJSON conversion error:", e);
      geojsonData = { type: "FeatureCollection", features: [] };
  }

  // Find boundary for the district
  let regionGeometry: any = null;
  const boundary = osmData.elements.find((e: any) => e.type === 'relation' && e.tags?.name === district);
  if (boundary && geojsonData) {
      const feature = geojsonData.features.find((f: any) => f.id === `relation/${boundary.id}`);
      if (feature && feature.geometry && (feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon')) {
          regionGeometry = feature.geometry;
      }
  }

  // Helper for point-in-polygon check
  const isInside = (lat: number, lon: number, geom: any) => {
    if (!geom) return true; // Fallback if no geometry found
    
    const checkPoly = (ptLat: number, ptLon: number, rings: any[][]) => {
      const outer = rings[0];
      let inside = false;
      for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
        const xi = outer[i][0], yi = outer[i][1];
        const xj = outer[j][0], yj = outer[j][1];
        const intersect = ((yi > ptLat) !== (yj > ptLat)) &&
            (ptLon < (xj - xi) * (ptLat - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    };

    if (geom.type === 'Polygon') {
      return checkPoly(lat, lon, geom.coordinates);
    } else if (geom.type === 'MultiPolygon') {
      return geom.coordinates.some((poly: any) => checkPoly(lat, lon, poly));
    }
    return true;
  };

  const typesCount: Record<string, number> = {};
  const businesses: any[] = [];

  for (const el of osmData.elements) {
    if ((el.type === 'node' || el.center) && el.tags) {
      const tags = el.tags;
      const lat = el.type === 'node' ? el.lat : el.center.lat;
      const lon = el.type === 'node' ? el.lon : el.center.lon;

      // Strict boundary check
      if (regionGeometry && !isInside(lat, lon, regionGeometry)) continue;
      
      // Determine business type by checking various tags in order
      let typeKey = (tags.shop || tags.amenity || tags.office || tags.healthcare || 
                      tags.craft || tags.leisure || tags.tourism || tags.industry || 
                      tags.emergency || tags.social_facility || tags.government || 
                      tags.club || tags.foundation || tags.ngo || tags.association || 
                      tags.building)?.toLowerCase();
      
      const exclude = [
        'parking', 'parking_entrance', 'bench', 'waste_basket', 'atm', 'recycling', 'toilets', 
        'street_lamp', 'crossing', 'waste_disposal', 'traffic_signals', 'post_box', 'bollard',
        'surveillance', 'fire_hydrant', 'place', 'boundary', 'gate', 'fence', 'wall', 'yes', 'no',
        'government', 'police', 'townhall', 'court', 'social_facility', 'religion', 'public_transport',
        'station', 'park', 'nature_reserve', 'protected_area', 'military', 'grave_yard', 'cemetery',
        'university', 'school', 'kindergarten', 'college', 'hospital', 'library', 'bus_stop',
        'bicycle_rental', 'artwork', 'fountain', 'viewpoint', 'waste_transfer_station', 'social_centre',
        'island', 'wood', 'forest', 'beach', 'garden', 'dog_park', 'playground'
      ];
      
      if (exclude.includes(typeKey)) typeKey = undefined;

      const name = tags.name || tags.brand || tags.operator || tags['contact:name'];
      if (!name) continue;

      // Additional name-based exclusion for government/public facilities
      const nameLower = name.toLowerCase();
      const nameExcludes = [
        'полици', 'мвд', 'увд', 'гпц', 'администраци', 'управа', 'префектур', 'многофункциональный центр', 
        'мои документы', 'суд ', 'прокуратур', 'налогов', 'ифнс', 'пенсионный фонд', 'пфр', 
        'социальн', 'центр социального', 'библиотек', 'школа', 'гимназия', 'лицей', 'детский сад',
        'университет', 'институт', 'академия', 'колледж', 'храм', 'церковь', 'мечеть', 'синагога',
        'больница', 'поликлиника', 'морской вокзал', 'автовокзал', 'жд вокзал', 'железнодорожн',
        'почта россии', 'почтов', 'отделение связи', 'отделение полиции', 'фсс', 'фнс', 'фссп',
        'гибдд', 'гаи', 'военкомат', 'загс', 'казначейство', 'росимущество',
        'российские железные дороги', 'ржд', 'ржд-', 'платформа', 'путевой', 'депо', 'локомотивн', 'станция'
      ];
      
      if (nameExcludes.some(ex => nameLower.includes(ex))) continue;
      
      // If we have a name but no typeKey, try to infer or use a default
      const inferredType = !typeKey ? 'Организация' : (typeMap[typeKey] || typeMap[tags.amenity] || typeMap[tags.shop] || typeMap[tags.office] || typeKey);
      
      const rusType = inferredType === typeKey ? (typeKey.charAt(0).toUpperCase() + typeKey.slice(1)) : inferredType;
      
      // Filter out residential if it's just a building without specific business tags
      if (typeKey === 'residential' && !tags.shop && !tags.amenity && !tags.office && !tags.name) continue;

      typesCount[rusType] = (typesCount[rusType] || 0) + 1;

      const addressForLink = tags['addr:street'] && tags['addr:housenumber']
        ? `Москва, ${tags['addr:street']} ${tags['addr:housenumber']}`
        : tags['addr:street']
          ? `Москва, ${tags['addr:street']} ${tags['addr:housenumber'] || ''}`.trim()
          : `Москва, ${name}`;

      businesses.push({
        id: `${el.type}_${el.id}`,
        name,
        type: rusType,
        lat,
        lon,
        address: tags['addr:street'] ? `${tags['addr:street']} ${tags['addr:housenumber'] || ''}`.trim() : (tags['addr:full'] || district),
        phone: tags.phone || tags['contact:phone'] || tags['phone:mobile'] || '',
        website: tags.website || tags['contact:website'] || null,
        hasWebsite: !!(tags.website || tags['contact:website']),
        yandex_maps_link: `https://yandex.ru/maps/?text=${encodeURIComponent(addressForLink)}&ll=${lon},${lat}&z=18`
      });
    }
  }

  const result = {
    types: Object.entries(typesCount).map(([name, count]) => ({ name, count })).sort((a,b) => b.count - a.count),
    businesses,
    regionGeometry
  };

  districtCache.set(district, { timestamp: Date.now(), data: result });
  return result;
}

app.get("/api/districts", (req, res) => {
  res.json(districtsList);
});

app.get("/api/businesses", async (req, res) => {
  const district = req.query.district as string;
  if (!district) return res.status(400).json({ error: "District required" });

  try {
     const data = await fetchDistrictData(district);
     res.json(data);
  } catch (e) {
     res.status(500).json({ error: "Failed to fetch data" });
  }
});
