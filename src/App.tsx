import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, Map as MapIcon, Filter, Info, MapPin, X, ChevronDown, ExternalLink, Activity, CheckCircle2, Ban } from 'lucide-react';
import { YMaps, Map, ObjectManager, ZoomControl, GeolocationControl, Polygon } from '@pbe/react-yandex-maps';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: any[]) {
  return twMerge(clsx(inputs));
}

// Custom Select Component for Categories and Statuses
function CustomSelect({ value, onChange, options, icon: Icon, placeholder }: any) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedLabel = options.find((o: any) => o.value === value)?.label || placeholder;

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
     const handler = (e: MouseEvent) => {
       if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
     };
     document.addEventListener('mousedown', handler);
     return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <div 
        className={cn(
          "w-full relative flex items-center bg-white border border-slate-200 rounded-lg hover:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all cursor-pointer", 
          isOpen && "ring-2 ring-blue-500/20 border-blue-500 bg-white"
        )}
        onClick={() => setIsOpen(!isOpen)}
      >
        <Icon className="ml-2 text-slate-400 shrink-0" size={14} />
        <div className="w-full pl-2 pr-8 py-1.5 text-xs text-slate-700 truncate font-medium">{selectedLabel}</div>
        <ChevronDown className={cn("absolute right-2 text-slate-400 transition-transform duration-300", isOpen && "rotate-180")} size={14} />
      </div>

      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ opacity: 0, y: -5, scale: 0.95 }} 
            animate={{ opacity: 1, y: 0, scale: 1 }} 
            exit={{ opacity: 0, y: -5, scale: 0.95 }}
            className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 rounded-2xl shadow-xl z-50 max-h-60 overflow-y-auto p-1.5"
          >
            {options.map((o: any) => (
              <div 
                key={o.value} 
                onClick={() => { onChange(o.value); setIsOpen(false); }}
                className={cn(
                  "px-3 py-2 text-sm cursor-pointer rounded-lg transition-all", 
                  value === o.value ? "bg-blue-50 text-blue-700 font-bold" : "hover:bg-slate-50 text-slate-600 font-medium"
                )}
              >
                {o.label}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface Business {
  id: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  address: string;
  phone: string;
  website: string | null;
  hasWebsite: boolean;
  yandex_maps_link: string;
  localStatus?: 'none' | 'rejected' | 'interested';
}

import { db } from './firebase';
import { collection, onSnapshot, doc, setDoc, serverTimestamp } from 'firebase/firestore';

const YANDEX_API_KEY = '6fe0bb30-68ab-4f00-8e7a-040b20adc406';

export default function App() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [types, setTypes] = useState<any[]>([]);
  
  const [districts, setDistricts] = useState<string[]>([]);
  const [selectedDistrict, setSelectedDistrict] = useState<string>('');
  const [isDistrictDropdownOpen, setIsDistrictDropdownOpen] = useState(false);
  const [districtSearch, setDistrictSearch] = useState('');
  
  const [districtBoundsGeoJson, setDistrictBoundsGeoJson] = useState<any>(null);

  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [searchDebounced, setSearchDebounced] = useState('');
  const [showInWorkList, setShowInWorkList] = useState(false);
  
  const [selectedType, setSelectedType] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'interested' | 'rejected' | 'new'>('all');
  const [selectedBusiness, setSelectedBusiness] = useState<Business | null>(null);

  const [localStatuses, setLocalStatuses] = useState<Record<string, 'none' | 'rejected' | 'interested'>>({});

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'statuses'), (snapshot) => {
      const statuses: Record<string, 'none' | 'rejected' | 'interested'> = {};
      snapshot.forEach((doc) => {
        const data = doc.data();
        if (data.status) {
          statuses[doc.id] = data.status;
        }
      });
      setLocalStatuses(statuses);
    });
    return () => unsub();
  }, []);

  const updateStatus = async (id: string, status: 'interested' | 'rejected' | 'none') => {
    try {
      // Optimistic update
      setLocalStatuses(prev => ({ ...prev, [id]: status }));
      
      const docRef = doc(db, 'statuses', id);
      await setDoc(docRef, {
        businessId: id,
        status: status,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (error) {
      console.error("Error updating status:", error);
    }
  };

  const [mapState, setMapState] = useState({
    center: [55.751574, 37.573856],
    zoom: 11
  });

  const mapRef = useRef<any>(null);

  // Load districts
  useEffect(() => {
    fetch('/api/districts')
      .then(async r => {
         if (!r.ok) throw new Error('API Error');
         return r.json();
      })
      .then(d => {
        setDistricts(d);
        setInitialLoading(false);
      })
      .catch(err => {
        console.error(err);
        setInitialLoading(false);
      });
  }, []);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Load district data
  useEffect(() => {
    if (!selectedDistrict || !districts.includes(selectedDistrict)) {
       setBusinesses([]);
       setDistrictBoundsGeoJson(null);
       return;
    }
    
    setLoading(true);

    let isSubscribed = true;
    const abortController = new AbortController();

    fetch(`/api/businesses?district=${encodeURIComponent(selectedDistrict)}`, { signal: abortController.signal })
      .then(async res => {
          if (!res.ok) throw new Error('Server error');
          return res.json();
      })
      .then(data => {
        if (!isSubscribed) return;
        setBusinesses(data.businesses);
        setTypes(data.types || []);
        if (data.regionGeometry) {
           setDistrictBoundsGeoJson(data.regionGeometry);
        }
        setLoading(false);
      })
      .catch(err => {
        if (err.name === 'AbortError') return;
        if (!isSubscribed) return;
        console.error(err);
        setLoading(false);
      });
      
    return () => { 
      isSubscribed = false; 
      abortController.abort();
    };
  }, [selectedDistrict]);

  const filteredBusinesses = useMemo(() => {
     let filtered = businesses.map(b => ({
        ...b,
        localStatus: localStatuses[b.id] || 'none'
     }));
     
     if (selectedType !== 'all') {
       filtered = filtered.filter(b => b.type === selectedType);
     }
     
     if (statusFilter !== 'all') {
       if (statusFilter === 'interested') filtered = filtered.filter(b => b.localStatus === 'interested');
       else if (statusFilter === 'rejected') filtered = filtered.filter(b => b.localStatus === 'rejected');
       else if (statusFilter === 'new') filtered = filtered.filter(b => b.localStatus === 'none');
     }
     
     if (searchDebounced) {
       const lowerQuery = searchDebounced.toLowerCase();
       filtered = filtered.filter(b => 
         (b.name && b.name.toLowerCase().includes(lowerQuery)) || 
         (b.address && b.address.toLowerCase().includes(lowerQuery))
       );
     }
     
     return filtered;
  }, [businesses, localStatuses, selectedType, statusFilter, searchDebounced]);

  // Sync selected business when local status changes
  useEffect(() => {
    if (selectedBusiness) {
      const updated = filteredBusinesses.find(b => b.id === selectedBusiness.id);
      if (updated) setSelectedBusiness(updated);
    }
  }, [localStatuses]);

  const stats = useMemo(() => {
    const total = businesses.length;
    const inWork = Object.values(localStatuses).filter(s => s === 'interested').length;
    return { total, inWork };
  }, [businesses, localStatuses]);

  const inWorkBusinesses = useMemo(() => businesses.filter(b => localStatuses[b.id] === 'interested').map(b => ({
    ...b,
    localStatus: localStatuses[b.id] as 'interested'
  })), [businesses, localStatuses]);

  const getMarkerColor = (b: Business) => {
    const status = localStatuses[b.id] || 'none';
    if (status === 'rejected') return '#cbd5e1'; // slate-300
    if (status === 'interested') return '#22c55e'; // green-500
    return '#f97316'; // orange-500 (default)
  };

  const objectManagerFeatures = useMemo(() => {
    return {
      type: 'FeatureCollection',
      features: filteredBusinesses.map(b => ({
        type: 'Feature',
        id: b.id,
        geometry: {
          type: 'Point',
          coordinates: [b.lat, b.lon]
        },
        properties: {
          hintContent: b.name,
          balloonContent: `
            <div style="padding: 12px; min-width: 180px; font-family: 'Inter', sans-serif;">
              <div style="font-size: 10px; text-transform: uppercase; color: #94a3b8; font-weight: 800; letter-spacing: 0.05em; margin-bottom: 2px;">${b.type}</div>
              <div style="font-weight: 800; font-size: 15px; color: #0f172a; line-height: 1.3; margin-bottom: 8px;">${b.name}</div>
              <div style="font-size: 13px; color: #64748b; margin-bottom: 8px; line-height: 1.4;">${b.address}</div>
              <a href="${b.yandex_maps_link}" target="_blank" style="display: inline-flex; align-items: center; justify-content: center; width: 100%; padding: 8px 12px; background: #2563eb; color: #fff; text-decoration: none; border-radius: 8px; font-size: 12px; font-weight: 700; transition: background 0.2s;">Открыть в Картах</a>
            </div>
          `,
          clusterCaption: b.name
        },
        options: {
          preset: 'islands#circleIcon',
          iconColor: getMarkerColor(b)
        }
      }))
    };
  }, [filteredBusinesses]);

  const onObjectEvent = (e: any) => {
    if (e.get('type') === 'click') {
      const objectId = e.get('objectId');
      const business = filteredBusinesses.find(b => b.id === objectId);
      if (business) {
        setSelectedBusiness(business);
      }
    }
  };

  const districtPolygonCoords = useMemo(() => {
     if (!districtBoundsGeoJson) return null;
     const type = districtBoundsGeoJson.type;
     const coords = districtBoundsGeoJson.coordinates;
     let rings: any[][] = [];
     if (type === 'Polygon') {
        rings.push(coords[0].map((c: number[]) => [c[1], c[0]]));
     } else if (type === 'MultiPolygon') {
        coords.forEach((poly: any) => rings.push(poly[0].map((c: number[]) => [c[1], c[0]])));
     }
     return rings;
  }, [districtBoundsGeoJson]);

  useEffect(() => {
     if (mapRef.current && districtPolygonCoords) {
        let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
        districtPolygonCoords.flat().forEach((c: number[]) => {
            if (c[0] < minLat) minLat = c[0]; if (c[0] > maxLat) maxLat = c[0];
            if (c[1] < minLon) minLon = c[1]; if (c[1] > maxLon) maxLon = c[1];
        });
        mapRef.current.setBounds([[minLat, minLon], [maxLat, maxLon]], { checkZoomRange: true, duration: 800 });
     }
  }, [districtPolygonCoords]);

  if (initialLoading) {
    return (
     <div className="h-screen w-full flex items-center justify-center bg-slate-50">
        <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }} className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full" />
     </div>
    );
  }

  const filteredDistrictsList = districts.filter(d => d.toLowerCase().includes(districtSearch.toLowerCase()));

  return (
    <div className="flex h-screen w-full bg-slate-50 font-sans overflow-hidden">
      {/* Sidebar */}
      <aside className="w-[300px] h-full bg-white border-r border-slate-200 shadow-xl z-50 flex flex-col relative shrink-0">
        <div className="p-3 border-b border-slate-100 bg-slate-50/30">
          <div className="flex items-center gap-2 mb-3">
            <div className="bg-blue-600 text-white w-8 h-8 rounded-lg flex items-center justify-center shadow-lg shadow-blue-600/30">
              <MapIcon size={16} />
            </div>
            <div>
              <h1 className="text-sm font-black text-slate-900 tracking-tight leading-none">Бизнес-радар</h1>
              <p className="text-[7px] uppercase font-bold text-slate-400 tracking-widest leading-none mt-1">Москва и МО</p>
            </div>
          </div>

          <div className="space-y-2">
            {/* District Selector */}
            <div className="relative">
              <div 
                className={cn(
                  "w-full relative flex items-center bg-white border border-slate-200 rounded-lg hover:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/10 transition-all cursor-text py-2",
                  isDistrictDropdownOpen && "border-blue-500 ring-2 ring-blue-500/10"
                )}
                onClick={() => setIsDistrictDropdownOpen(true)}
              >
                <MapPin className="ml-3 text-blue-500 shrink-0" size={14} />
                <input 
                  type="text"
                  value={isDistrictDropdownOpen ? districtSearch : (selectedDistrict || '')}
                  onChange={(e) => setDistrictSearch(e.target.value)}
                  onFocus={() => { setIsDistrictDropdownOpen(true); setDistrictSearch(''); }}
                  onBlur={() => setTimeout(() => setIsDistrictDropdownOpen(false), 200)}
                  placeholder="Выберите район..."
                  className="w-full bg-transparent pl-2 pr-8 text-xs font-semibold focus:outline-none placeholder-slate-400"
                />
                <ChevronDown className={cn("absolute right-3 text-slate-400 transition-transform duration-300", isDistrictDropdownOpen && "rotate-180")} size={12} />
              </div>
              <AnimatePresence>
                {isDistrictDropdownOpen && (
                  <motion.div 
                    initial={{ opacity: 0, scale: 0.98, y: -5 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, y: -5 }}
                    className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl z-[100] max-h-64 overflow-y-auto p-1"
                  >
                    {filteredDistrictsList.map(d => (
                      <div 
                        key={d} 
                        onMouseDown={() => { setSelectedDistrict(d); setIsDistrictDropdownOpen(false); setDistrictSearch(''); }}
                        className={cn("px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-all mb-0.5", selectedDistrict === d ? "bg-blue-600 text-white" : "hover:bg-slate-50 text-slate-700")}
                      >
                        {d}
                      </div>
                    ))}
                    {filteredDistrictsList.length === 0 && <div className="p-3 text-center text-slate-400 text-xs font-bold uppercase tracking-widest">Не найдено</div>}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Global Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input 
                type="text" 
                placeholder="Поиск..." 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/10 transition-all shadow-sm"
              />
            </div>

            {/* Filters Row */}
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <CustomSelect 
                  value={selectedType}
                  onChange={setSelectedType}
                  options={[{ value: 'all', label: 'Все категории' }, ...types.map(t => ({ value: t.name, label: `${t.name} (${t.count})` }))]}
                  icon={Filter}
                  placeholder="Тип"
                />
              </div>
              <div className="flex-1 min-w-0">
                <CustomSelect 
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: 'all', label: 'Все статусы' },
                    { value: 'new', label: 'Новые' },
                    { value: 'interested', label: 'В работе' },
                    { value: 'rejected', label: 'Отказ' }
                  ]}
                  icon={Activity}
                  placeholder="Статус"
                />
              </div>
            </div>
            
            <div className="flex items-center gap-1.5 px-1 py-1 rounded-lg bg-orange-50/50 border border-orange-100/50 mb-2">
              <Info size={10} className="text-orange-500 shrink-0" />
              <p className="text-[9px] font-bold text-slate-600 leading-tight">
                <span className="text-orange-600 font-black">Справка:</span> статус <span className="text-orange-600 font-black">«Новые»</span> — это объекты, которые вы еще не пометили. Прогресс сохраняется автоматически.
              </p>
            </div>
          </div>
        </div>

        {/* Stats Section */}
        {selectedDistrict && (
          <div className="px-4 py-3 grid grid-cols-2 gap-3 bg-slate-50/50">
            <div className="bg-white p-3 rounded-xl border border-slate-100 shadow-sm">
              <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Всего</div>
              <div className="text-lg font-black text-slate-900">{loading ? '...' : stats.total}</div>
            </div>
            <button 
              onClick={() => setShowInWorkList(true)}
              className={cn(
                "bg-white p-3 rounded-xl border shadow-sm border-l-4 transition-all text-left hover:border-blue-300",
                stats.inWork > 0 ? "border-l-green-500" : "border-l-slate-200"
              )}
            >
              <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-0.5">В работе</div>
              <div className={cn("text-lg font-black", stats.inWork > 0 ? "text-green-600" : "text-slate-300")}>{stats.inWork}</div>
            </button>
          </div>
        )}

        {/* Business List */}
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2 bg-slate-50/20 scrollbar-thin">
          {loading ? (
             <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center">
                <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }} className="mb-3 text-blue-500">
                   <Activity size={24} />
                </motion.div>
                <p className="text-[10px] font-black uppercase tracking-widest">Загрузка данных...</p>
             </div>
          ) : !selectedDistrict ? (
             <div className="h-full flex flex-col items-center justify-center text-slate-400 px-6 text-center opacity-60">
                <MapIcon size={32} className="mb-4" />
                <p className="text-[10px] font-bold">Выберите район в поиске выше</p>
             </div>
          ) : (
            <>
              {filteredBusinesses.map(b => (
                <motion.div 
                  layout
                  key={b.id}
                  onClick={() => setSelectedBusiness(b)}
                  className={cn(
                    "p-2 rounded-lg border transition-all cursor-pointer group relative bg-white",
                    selectedBusiness?.id === b.id ? "border-blue-500 shadow-md ring-1 ring-blue-500/20" : "border-slate-100 hover:border-blue-200"
                  )}
                >
                  <div className={cn(
                    "absolute top-0 left-0 w-1 h-full rounded-l-lg",
                    b.localStatus === 'interested' ? "bg-green-500" : b.localStatus === 'rejected' ? "bg-slate-300" : "bg-orange-500"
                  )} />
                  <div className="flex justify-between items-start mb-0.5 gap-2">
                    <h3 className="font-bold text-slate-900 text-[11px] leading-tight line-clamp-1 group-hover:text-blue-600">{b.name}</h3>
                  </div>
                  <div className="flex items-center gap-1 text-[9px] text-slate-400">
                    <MapPin size={8} className="shrink-0" />
                    <span className="truncate">{b.address}</span>
                  </div>
                </motion.div>
              ))}
            </>
          )}
        </div>
      </aside>

      {/* Map View */}
      <main className="flex-1 relative bg-slate-200 overflow-hidden">
        <YMaps query={{ apikey: YANDEX_API_KEY }}>
          <Map 
            state={mapState} 
            instanceRef={mapRef}
            className="w-full h-full"
            onClick={(e: any) => {
              // Only close if clicking the map background, not markers or popups
              if (e.get('target') === mapRef.current) {
                setSelectedBusiness(null);
              }
            }}
            options={{ 
              suppressMapOpenBlock: true, 
              copyrightLogoVisible: false, 
              copyrightProvidersVisible: false, 
              copyrightUaVisible: false,
              yandexMapDisablePoiInteractivity: true
            }}
          >
            <ZoomControl options={{ position: { right: 20, top: 20 } }} />
            <GeolocationControl options={{ position: { right: 20, top: 160 } }} />
            
            {districtPolygonCoords && districtPolygonCoords.map((ring, idx) => (
              <Polygon 
                key={idx}
                geometry={[ring]} 
                options={{ 
                  fillOpacity: 0.05, 
                  fillColor: '#2563eb', 
                  strokeColor: '#2563eb', 
                  strokeWidth: 4, 
                  strokeOpacity: 0.3,
                  draggable: false,
                  interactive: false // Don't block map clicks
                }} 
              />
            ))}

            <ObjectManager
              options={{ clusterize: true, gridSize: 64 }}
              objects={{ 
                openBalloonOnClick: false, 
                preset: 'islands#circleIcon',
                iconColor: '#f97316'
              }}
              clusters={{ 
                openBalloonOnClick: false, 
                preset: 'islands#invertedBlueClusterIcons' 
              }}
              features={objectManagerFeatures}
              modules={['objectManager.addon.objectsBalloon', 'objectManager.addon.objectsHint']}
              onClick={onObjectEvent}
            />
          </Map>
        </YMaps>

        {/* Action Panel Placeholder when nothing selected */}
        {!selectedBusiness && selectedDistrict && !loading && (
          <div className="absolute top-6 left-6 z-40 bg-white/80 backdrop-blur-md px-4 py-2 rounded-full border border-slate-200 shadow-sm flex items-center gap-3">
             <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
             <p className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">{selectedDistrict}: {stats.total} объектов</p>
          </div>
        )}

        {/* Selected View Card - SMALL AND DRAGGABLE */}
        <AnimatePresence>
          {selectedBusiness && (
            <motion.div 
              key={selectedBusiness.id}
              drag
              dragMomentum={false}
              dragElastic={0}
              initial={{ x: 350, opacity: 0 }} 
              animate={{ x: 0, opacity: 1 }} 
              exit={{ x: 350, opacity: 0 }}
              className="absolute top-6 right-6 w-64 bg-white shadow-2xl z-[70] rounded-2xl border border-slate-100 flex flex-col overflow-hidden cursor-grab active:cursor-grabbing"
            >
                <div className="p-3 flex justify-between items-start bg-slate-50/50 border-b border-slate-100">
                  <button 
                    onClick={() => setSelectedBusiness(null)}
                    className="p-1 text-slate-400 hover:text-slate-900 rounded-lg hover:bg-slate-200"
                  >
                    <X size={16} />
                  </button>
                  <div className="bg-blue-600 text-white px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-widest">{selectedBusiness.type}</div>
                </div>

                <div className="p-4 space-y-3">
                  <h2 className="text-sm font-black text-slate-900 leading-tight select-text">{selectedBusiness.name}</h2>
                  
                  <div className="space-y-1.5">
                    <div className="flex gap-2 text-[10px] font-semibold text-slate-600 select-text">
                      <MapPin className="text-blue-500 shrink-0" size={10} />
                      <span>{selectedBusiness.address}</span>
                    </div>
                    {selectedBusiness.phone && (
                      <div className="flex gap-2 text-[10px] font-semibold text-slate-600 select-text">
                        <Activity className="text-blue-500 shrink-0" size={10} />
                        <span>{selectedBusiness.phone}</span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <a 
                      href={selectedBusiness.yandex_maps_link} target="_blank" rel="noreferrer"
                      className="flex items-center justify-center gap-2 w-full py-1.5 bg-blue-600 text-white rounded-lg font-bold text-[9px] uppercase tracking-widest transition-all hover:bg-blue-700"
                    >
                      Карты <ExternalLink size={9} />
                    </a>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex gap-2">
                     <button 
                        onClick={() => updateStatus(selectedBusiness!.id, 'interested')}
                        className={cn(
                          "flex-1 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest transition-all",
                          selectedBusiness.localStatus === 'interested' ? "bg-green-600 text-white shadow-md shadow-green-600/30" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        )}
                     >
                       В работу
                     </button>
                     <button 
                        onClick={() => updateStatus(selectedBusiness!.id, 'rejected')}
                        className={cn(
                          "flex-1 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest transition-all",
                          selectedBusiness.localStatus === 'rejected' ? "bg-slate-800 text-white shadow-md" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        )}
                     >
                       Отказ
                     </button>
                  </div>
                </div>
              </motion.div>
          )}
        </AnimatePresence>

        {/* In Work List Popup */}
        <AnimatePresence>
          {showInWorkList && (
            <div className="absolute inset-0 z-[100] flex items-center justify-center p-6 bg-slate-900/20 backdrop-blur-sm">
              <motion.div 
                initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
                className="bg-white w-full max-w-sm max-h-[70vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              >
                <div className="p-4 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="font-black text-slate-900">В работе ({inWorkBusinesses.length})</h3>
                  <button onClick={() => setShowInWorkList(false)} className="p-1 hover:bg-slate-100 rounded-lg text-slate-400"><X size={20} /></button>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {inWorkBusinesses.map(b => (
                    <div key={b.id} className="p-3 bg-slate-50 rounded-xl flex justify-between items-center gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[11px] text-slate-900 truncate">{b.name}</div>
                        <div className="text-[10px] text-slate-400 truncate">{b.address}</div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button onClick={() => { setSelectedBusiness(b); setShowInWorkList(false); }} className="p-1.5 bg-white rounded-lg border border-slate-200 text-blue-600"><MapPin size={14} /></button>
                        <button onClick={() => updateStatus(b.id, 'none')} className="p-1.5 bg-white rounded-lg border border-slate-200 text-slate-400 hover:text-red-500"><Ban size={14} /></button>
                      </div>
                    </div>
                  ))}
                  {inWorkBusinesses.length === 0 && <div className="py-10 text-center text-[10px] font-bold text-slate-300">Список пуст</div>}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
