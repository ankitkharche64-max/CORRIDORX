import React, { useState, useEffect, useRef } from 'react';
import { 
  MapPin, 
  Search, 
  Crosshair, 
  Loader2, 
  CheckCircle2, 
  AlertTriangle,
  RotateCcw
} from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { configureMapLibreWorker, geoapifyService, getMapLibreStyleUrl, getOsmFallbackStyle, hasGeoapifyKey } from '../services/geoapifyService';

export const LocationPicker = ({
  initialLocation,
  onLocationSelected,
  label = "Select Pickup Point"
}) => {
  const [selectedLocation, setSelectedLocation] = useState(initialLocation || {
    lat: 18.5074,
    lng: 73.8065,
    formattedAddress: 'Karvenagar, Pune, Maharashtra, India',
    shortTitle: 'Karvenagar'
  });

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
  const [searchError, setSearchError] = useState(null);

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const debounceTimerRef = useRef(null);

  // Initialize MapLibre GL
  useEffect(() => {
    if (!mapContainerRef.current) return;
    configureMapLibreWorker();
    let fallbackApplied = false;

    const initialLat = selectedLocation?.lat || selectedLocation?.latitude || 18.5074;
    const initialLng = selectedLocation?.lng || selectedLocation?.longitude || 73.8065;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getMapLibreStyleUrl(),
      center: [initialLng, initialLat],
      zoom: 14,
      attributionControl: true
    });

    map.on('error', (evt) => {
      const msg = evt?.error?.message || '';
      if (!fallbackApplied && (msg.includes('style') || msg.includes('Failed to fetch') || msg.includes('401') || msg.includes('403') || evt?.sourceId === undefined)) {
        fallbackApplied = true;
        try {
          map.setStyle(getOsmFallbackStyle());
        } catch (err) {
          console.warn('LocationPicker fallback style failed:', err);
        }
      }
    });

    mapInstanceRef.current = map;

    // Draggable Marker
    const el = document.createElement('div');
    el.className = 'interactive-picker-marker';
    el.innerHTML = `
      <div style="position: relative; width: 36px; height: 36px; background: #dc2626; border-radius: 50%; border: 3px solid #ffffff; box-shadow: 0 4px 14px rgba(220, 38, 38, 0.8); display: flex; align-items: center; justify-content: center; cursor: grab;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
          <circle cx="12" cy="10" r="3"/>
        </svg>
      </div>
    `;

    const marker = new maplibregl.Marker({ element: el, draggable: true })
      .setLngLat([initialLng, initialLat])
      .addTo(map);

    markerRef.current = marker;

    const handleCoordsChange = async (lat, lng) => {
      setIsReverseGeocoding(true);
      try {
        const rev = await geoapifyService.reverseGeocode(lat, lng);
        const newLoc = {
          lat,
          lng,
          latitude: lat,
          longitude: lng,
          formattedAddress: rev.address,
          name: rev.name,
          shortTitle: rev.shortTitle,
          source: 'MAP_DRAG'
        };
        setSelectedLocation(newLoc);
        if (onLocationSelected) onLocationSelected(newLoc);
      } catch (err) {
        console.warn('Reverse geocode error:', err);
      } finally {
        setIsReverseGeocoding(false);
      }
    };

    marker.on('dragend', () => {
      const lngLat = marker.getLngLat();
      handleCoordsChange(+lngLat.lat.toFixed(6), +lngLat.lng.toFixed(6));
    });

    map.on('click', (e) => {
      marker.setLngLat(e.lngLat);
      handleCoordsChange(+e.lngLat.lat.toFixed(6), +e.lngLat.lng.toFixed(6));
    });

    return () => {
      marker.remove();
      map.remove();
    };
  }, []);

  // Update marker position when selectedLocation changes externally
  useEffect(() => {
    if (!mapInstanceRef.current || !markerRef.current || !selectedLocation) return;
    const lat = selectedLocation.lat ?? selectedLocation.latitude;
    const lng = selectedLocation.lng ?? selectedLocation.longitude;
    if (lat && lng) {
      markerRef.current.setLngLat([lng, lat]);
      mapInstanceRef.current.flyTo({ center: [lng, lat], zoom: 14 });
    }
  }, [selectedLocation?.lat, selectedLocation?.lng, selectedLocation?.latitude, selectedLocation?.longitude]);

  // Autocomplete debounced search
  useEffect(() => {
    if (!query || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        if (hasGeoapifyKey()) {
          const res = await geoapifyService.autocomplete(query);
          setSuggestions(res);
        } else {
          // Preset Indian cities fallback
          const presets = [
            { name: 'Karvenagar, Pune, Maharashtra', shortTitle: 'Karvenagar, Pune', lat: 18.5074, lng: 73.8065 },
            { name: 'Kothrud, Pune, Maharashtra', shortTitle: 'Kothrud, Pune', lat: 18.5015, lng: 73.8040 },
            { name: 'Shivajinagar, Pune, Maharashtra', shortTitle: 'Shivajinagar, Pune', lat: 18.5314, lng: 73.8446 },
            { name: 'Connaught Place, New Delhi', shortTitle: 'CP, New Delhi', lat: 28.6315, lng: 77.2167 },
            { name: 'Bandra, Mumbai, Maharashtra', shortTitle: 'Bandra, Mumbai', lat: 19.0544, lng: 72.8402 },
            { name: 'Indiranagar, Bengaluru, Karnataka', shortTitle: 'Indiranagar, Bengaluru', lat: 12.9784, lng: 77.6408 }
          ].filter(p => p.name.toLowerCase().includes(query.toLowerCase()));
          setSuggestions(presets);
        }
      } catch (err) {
        setSearchError('Location service unavailable');
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => clearTimeout(debounceTimerRef.current);
  }, [query]);

  const selectPlace = (item) => {
    const newLoc = {
      lat: item.lat,
      lng: item.lng,
      latitude: item.lat,
      longitude: item.lng,
      formattedAddress: item.address || item.name,
      name: item.name,
      shortTitle: item.shortTitle || item.name.split(',')[0],
      source: 'GEOAPIFY_SEARCH'
    };
    setSelectedLocation(newLoc);
    setSuggestions([]);
    setQuery('');
    if (onLocationSelected) onLocationSelected(newLoc);
  };

  const useCurrentGps = () => {
    if (!navigator.geolocation) {
      alert('Geolocation not supported by your browser');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = +pos.coords.latitude.toFixed(6);
        const lng = +pos.coords.longitude.toFixed(6);
        setIsReverseGeocoding(true);
        try {
          const rev = await geoapifyService.reverseGeocode(lat, lng);
          const newLoc = {
            lat,
            lng,
            latitude: lat,
            longitude: lng,
            formattedAddress: rev.address,
            name: rev.name,
            shortTitle: rev.shortTitle,
            source: 'DEVICE_GPS'
          };
          setSelectedLocation(newLoc);
          if (onLocationSelected) onLocationSelected(newLoc);
        } catch (_) {}
        finally {
          setIsReverseGeocoding(false);
        }
      },
      (err) => {
        console.warn('GPS denied or error:', err);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4">
      <div className="flex items-center justify-between">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
          {label}
        </label>
        <button
          type="button"
          onClick={useCurrentGps}
          className="text-xs text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1.5"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Use Current GPS</span>
        </button>
      </div>

      {/* Autocomplete Search Input */}
      <div className="relative">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any location in India (e.g. Pune, Bandra, Delhi)..."
            className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-10 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-red-500"
          />
          {isSearching && (
            <Loader2 className="w-4 h-4 text-red-400 animate-spin absolute right-3.5 top-3.5" />
          )}
        </div>

        {/* Suggestions Dropdown */}
        {suggestions.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-2 bg-slate-950 border border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden divide-y divide-slate-800/60 max-h-60 overflow-y-auto">
            {suggestions.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => selectPlace(item)}
                className="w-full text-left p-3 hover:bg-slate-900 flex items-start gap-2.5 transition-colors"
              >
                <MapPin className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-white line-clamp-1">{item.shortTitle || item.name}</div>
                  <div className="text-[11px] text-slate-400 line-clamp-1">{item.address || item.name}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Current Selection Pin Card */}
      <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800/80 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2.5 truncate">
          <MapPin className="w-4 h-4 text-red-500 shrink-0" />
          <span className="text-slate-300 truncate">
            {isReverseGeocoding ? (
              <span className="text-amber-400 animate-pulse">Resolving address...</span>
            ) : (
              selectedLocation?.formattedAddress || selectedLocation?.name || 'No location selected'
            )}
          </span>
        </div>
        <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 shrink-0 ml-2">
          TARGET SET
        </span>
      </div>

      {/* MapLibre GL Interactive Map */}
      <div className="h-64 rounded-2xl overflow-hidden border border-slate-800 relative">
        <div ref={mapContainerRef} className="w-full h-full" />
        <div className="absolute bottom-2 left-2 right-2 bg-slate-950/80 backdrop-blur-md border border-slate-800 px-3 py-1.5 rounded-xl text-center pointer-events-none">
          <p className="text-[11px] text-slate-300 font-medium">
            💡 Click anywhere or drag the red marker to fine-tune pickup spot
          </p>
        </div>
      </div>
    </div>
  );
};

export default LocationPicker;
