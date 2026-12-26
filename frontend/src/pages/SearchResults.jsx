import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  HiOutlineSearch,
  HiOutlineAdjustments,
  HiOutlineX,
  HiOutlineScale,
  HiOutlineOfficeBuilding,
  HiOutlineLocationMarker,
  HiOutlineViewGrid,
  HiOutlineMap,
  HiOutlineViewBoards,
  HiOutlineBookmark,
} from 'react-icons/hi';
import { hostelService, favoriteService, userService } from '../services';
import { useAuth } from '../hooks/useAuth';
import { useDebounce } from '../hooks/useDebounce';
import HostelCard from '../components/hostel/HostelCard';
import HostelMap from '../components/hostel/HostelMap';
import { CardSkeleton, EmptyState, Pagination, Alert, Button, Modal, Input } from '../components/common';
import { getAmenityMeta } from '../utils/amenities';
import { useCompareIds, clearCompareIds } from '../utils/compareStorage';
import toast from 'react-hot-toast';

const AMENITY_KEYS = [
  'wifi',
  'ac',
  'food',
  'laundry',
  'parking',
  'gym',
  'library',
  'cctv',
  'power_backup',
  'hot_water',
  'study_room',
  'attached_bathroom',
];

const CITY_COORDS = [
  { label: 'Pune', lat: 18.5204, lng: 73.8567 },
  { label: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { label: 'Bangalore', lat: 12.9716, lng: 77.5946 },
  { label: 'Delhi', lat: 28.6139, lng: 77.209 },
  { label: 'Hyderabad', lat: 17.385, lng: 78.4867 },
];

const parseFiltersFromParams = (params) => ({
  search: params.get('q') || params.get('search') || '',
  type: params.get('type') || '',
  roomType: params.get('roomType') || '',
  city: params.get('city') || '',
  locality: params.get('locality') || '',
  minPrice: params.get('minPrice') || '',
  maxPrice: params.get('maxPrice') || '',
  amenities: params.get('amenities')?.split(',').filter(Boolean) || [],
  rating: params.get('rating') || '',
  available: params.get('available') === 'true',
  lat: params.get('lat') || '',
  lng: params.get('lng') || '',
  radiusKm: params.get('radiusKm') || '10',
  view: params.get('view') || 'grid',
  sort: params.get('sort') || (params.get('lat') && params.get('lng') ? 'distance' : '-rating'),
  page: Math.max(1, Number(params.get('page')) || 1),
});

const buildQueryParams = (parsed) => {
  const params = {
    page: parsed.page,
    limit: 12,
    sort: parsed.sort,
  };
  if (parsed.search) params.search = parsed.search;
  if (parsed.type) params.type = parsed.type;
  if (parsed.roomType) params.roomType = parsed.roomType;
  if (parsed.city) params.city = parsed.city;
  if (parsed.locality) params.locality = parsed.locality;
  if (parsed.minPrice) params.minPrice = parsed.minPrice;
  if (parsed.maxPrice) params.maxPrice = parsed.maxPrice;
  if (parsed.amenities.length) params.amenities = parsed.amenities.join(',');
  if (parsed.rating) params.rating = parsed.rating;
  if (parsed.available) params.available = true;
  if (parsed.lat && parsed.lng) {
    params.lat = parsed.lat;
    params.lng = parsed.lng;
    params.radiusKm = parsed.radiusKm || '10';
  }
  return params;
};

const SearchResults = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const compareIds = useCompareIds();

  const searchKey = searchParams.toString();
  const urlFilters = useMemo(() => parseFiltersFromParams(new URLSearchParams(searchKey)), [searchKey]);

  const [draftFilters, setDraftFilters] = useState(urlFilters);
  const [searchInput, setSearchInput] = useState(urlFilters.search);
  const debouncedSearch = useDebounce(searchInput, 350);

  const [hostels, setHostels] = useState([]);
  const [favoriteIds, setFavoriteIds] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveSearchName, setSaveSearchName] = useState('');
  const [savingSearch, setSavingSearch] = useState(false);

  const syncUrlParams = useCallback(
    (next) => {
      const sp = new URLSearchParams();
      if (next.search) sp.set('q', next.search);
      if (next.type) sp.set('type', next.type);
      if (next.roomType) sp.set('roomType', next.roomType);
      if (next.city) sp.set('city', next.city);
      if (next.locality) sp.set('locality', next.locality);
      if (next.minPrice) sp.set('minPrice', next.minPrice);
      if (next.maxPrice) sp.set('maxPrice', next.maxPrice);
      if (next.amenities?.length) sp.set('amenities', next.amenities.join(','));
      if (next.rating) sp.set('rating', next.rating);
      if (next.available) sp.set('available', 'true');
      if (next.lat && next.lng) {
        sp.set('lat', String(next.lat));
        sp.set('lng', String(next.lng));
        if (next.radiusKm && next.radiusKm !== '10') sp.set('radiusKm', String(next.radiusKm));
      }
      if (next.view && next.view !== 'grid') sp.set('view', next.view);
      const defaultSort = next.lat && next.lng ? 'distance' : '-rating';
      if (next.sort && next.sort !== defaultSort) sp.set('sort', next.sort);
      if (next.page && next.page > 1) sp.set('page', String(next.page));
      setSearchParams(sp, { replace: true });
    },
    [setSearchParams]
  );

  // Sync debounced search input into URL params cleanly
  useEffect(() => {
    const trimmed = debouncedSearch.trim();
    if (trimmed === urlFilters.search) return;
    syncUrlParams({ ...urlFilters, search: trimmed, page: 1 });
  }, [debouncedSearch, urlFilters, syncUrlParams]);

  const fetchHostelsForFilters = useCallback((parsed) => {
    const params = buildQueryParams(parsed);
    const request =
      parsed.lat && parsed.lng && parsed.sort === 'distance'
        ? hostelService.getNearby(params)
        : hostelService.getAll(params);
    return request;
  }, []);

  const loadResults = useCallback(
    (activeFilters) => {
      setErrorMsg('');
      setLoading(true);
      return fetchHostelsForFilters(activeFilters)
        .then(({ data }) => {
          setHostels(data.hostels || []);
          setTotal(data.total || 0);
          setTotalPages(data.totalPages || 0);
        })
        .catch((err) => {
          setErrorMsg(
            err.response?.data?.errors?.[0]?.message ||
              err.response?.data?.message ||
              'Unable to load hostels right now.'
          );
        })
        .finally(() => setLoading(false));
    },
    [fetchHostelsForFilters]
  );

  // Fetch when URL query string changes
  useEffect(() => {
    let active = true;
    fetchHostelsForFilters(urlFilters)
      .then(({ data }) => {
        if (!active) return;
        setDraftFilters(urlFilters);
        setSearchInput(urlFilters.search);
        setErrorMsg('');
        setHostels(data.hostels || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 0);
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(
            err.response?.data?.errors?.[0]?.message ||
              err.response?.data?.message ||
              'Unable to load hostels right now.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [urlFilters, fetchHostelsForFilters]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    favoriteService
      .getMy()
      .then(({ data }) => {
        if (!active) return;
        setFavoriteIds(new Set((data.favorites || []).map((f) => f.hostel?._id).filter(Boolean)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user]);

  const applyAndFetch = (nextFilters) => {
    setLoading(true);
    setDraftFilters(nextFilters);
    syncUrlParams(nextFilters);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    applyAndFetch({ ...draftFilters, search: searchInput.trim(), page: 1 });
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const lat = position.coords.latitude.toFixed(5);
        const lng = position.coords.longitude.toFixed(5);
        applyAndFetch({
          ...urlFilters,
          lat,
          lng,
          radiusKm: urlFilters.radiusKm || '10',
          sort: 'distance',
          view: urlFilters.view === 'grid' ? 'split' : urlFilters.view,
          page: 1,
        });
        toast.success('Showing hostels near your location');
      },
      () => {
        setLocating(false);
        toast.error('Unable to access location. Try selecting a city preset in Filters.');
      },
      { timeout: 8000 }
    );
  };

  const toggleAmenity = (amenity) => {
    setDraftFilters((prev) => ({
      ...prev,
      amenities: prev.amenities.includes(amenity)
        ? prev.amenities.filter((a) => a !== amenity)
        : [...prev.amenities, amenity],
    }));
  };

  const clearFilters = () => {
    const reset = {
      search: '',
      type: '',
      roomType: '',
      city: '',
      locality: '',
      minPrice: '',
      maxPrice: '',
      amenities: [],
      rating: '',
      available: false,
      lat: '',
      lng: '',
      radiusKm: '10',
      view: urlFilters.view,
      sort: '-rating',
      page: 1,
    };
    setSearchInput('');
    setShowFilters(false);
    applyAndFetch(reset);
  };

  const handleSaveSearch = async (e) => {
    e.preventDefault();
    if (!saveSearchName.trim()) return;
    setSavingSearch(true);
    try {
      await userService.saveSearch({
        name: saveSearchName.trim(),
        filters: {
          search: urlFilters.search,
          city: urlFilters.city,
          locality: urlFilters.locality,
          type: urlFilters.type,
          roomType: urlFilters.roomType,
          minPrice: urlFilters.minPrice || undefined,
          maxPrice: urlFilters.maxPrice || undefined,
          rating: urlFilters.rating || undefined,
          amenities: urlFilters.amenities,
          available: urlFilters.available,
          ...(hasGeo
            ? {
                lat: Number(urlFilters.lat),
                lng: Number(urlFilters.lng),
                radiusKm: Number(urlFilters.radiusKm || 10),
              }
            : {}),
        },
      });
      toast.success('Search preferences saved to your dashboard');
      setSaveModalOpen(false);
      setSaveSearchName('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to save search');
    } finally {
      setSavingSearch(false);
    }
  };

  const hasGeo = Boolean(urlFilters.lat && urlFilters.lng);

  const activeFilterCount =
    [
      urlFilters.type,
      urlFilters.roomType,
      urlFilters.city,
      urlFilters.locality,
      urlFilters.minPrice,
      urlFilters.maxPrice,
      urlFilters.rating,
      urlFilters.available ? 'available' : '',
      hasGeo ? 'geo' : '',
    ].filter(Boolean).length + urlFilters.amenities.length;

  const mapCenter = hasGeo
    ? { lat: Number(urlFilters.lat), lng: Number(urlFilters.lng) }
    : null;

  return (
    <div className="min-h-screen pt-20 pb-20 bg-surface-50 dark:bg-surface-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
              Explore Student Hostels
            </h1>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
              Search by name, city, college, or locality, compare prices, and view properties on the map.
            </p>
          </div>

          {/* View Mode Toggle */}
          <div className="inline-flex items-center p-1 rounded-xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 self-start">
            {[
              { id: 'grid', label: 'Grid', icon: HiOutlineViewGrid },
              { id: 'split', label: 'Split', icon: HiOutlineViewBoards },
              { id: 'map', label: 'Map', icon: HiOutlineMap },
            ].map((mode) => {
              const Icon = mode.icon;
              const active = urlFilters.view === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => syncUrlParams({ ...urlFilters, view: mode.id })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-primary-600 text-white shadow-xs'
                      : 'text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search, Nearby & Sort Controls */}
        <div className="flex flex-col lg:flex-row gap-3 mb-5">
          <form onSubmit={handleSearchSubmit} className="flex-1 flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1 relative">
              <HiOutlineSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-400" />
              <label htmlFor="search-query" className="sr-only">
                Search hostels, cities, or localities
              </label>
              <input
                id="search-query"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search hostel name, street, college, or city..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 focus:outline-none"
              />
            </div>
            <Button type="submit" size="lg" className="shrink-0">
              Search
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant={hasGeo ? 'primary' : 'outline'}
              size="md"
              isLoading={locating}
              onClick={handleUseMyLocation}
              className="py-2.5"
            >
              <HiOutlineLocationMarker className="w-4 h-4" />
              Near Me
            </Button>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
                showFilters || activeFilterCount > 0
                  ? 'border-primary-600 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300'
                  : 'border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-700 dark:text-surface-200 hover:bg-surface-50'
              }`}
            >
              <HiOutlineAdjustments className="w-4 h-4" />
              Filters
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-primary-600 text-white text-xs leading-none">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <label htmlFor="sort-select" className="sr-only">
              Sort hostels
            </label>
            <select
              id="sort-select"
              value={urlFilters.sort}
              onChange={(e) => applyAndFetch({ ...urlFilters, sort: e.target.value, page: 1 })}
              className="px-3.5 py-2.5 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm font-medium text-surface-700 dark:text-surface-200 focus:border-primary-600 focus:outline-none"
            >
              {hasGeo && <option value="distance">Nearest First</option>}
              <option value="-rating">Top Rated</option>
              <option value="popularity">Most Popular</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="-createdAt">Newest First</option>
            </select>
          </div>
        </div>

        {/* Expandable Filters Panel */}
        {showFilters && (
          <div className="mb-6 p-6 rounded-2xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 shadow-xs space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-surface-900 dark:text-white">
                Filter Hostels
              </h2>
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline"
              >
                Reset all filters
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  City
                </label>
                <input
                  type="text"
                  value={draftFilters.city}
                  onChange={(e) => setDraftFilters({ ...draftFilters, city: e.target.value })}
                  placeholder="e.g. Pune"
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Locality / College Area
                </label>
                <input
                  type="text"
                  value={draftFilters.locality}
                  onChange={(e) => setDraftFilters({ ...draftFilters, locality: e.target.value })}
                  placeholder="e.g. Koregaon Park, FC Road"
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Hostel Type
                </label>
                <select
                  value={draftFilters.type}
                  onChange={(e) => setDraftFilters({ ...draftFilters, type: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                >
                  <option value="">All Types</option>
                  <option value="boys">Boys</option>
                  <option value="girls">Girls</option>
                  <option value="coed">Co-ed</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Room Sharing
                </label>
                <select
                  value={draftFilters.roomType}
                  onChange={(e) => setDraftFilters({ ...draftFilters, roomType: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                >
                  <option value="">Any Room Type</option>
                  <option value="single">Single</option>
                  <option value="double">Double</option>
                  <option value="triple">Triple</option>
                  <option value="dormitory">Dormitory</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Min Price (₹/mo)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draftFilters.minPrice}
                  onChange={(e) => setDraftFilters({ ...draftFilters, minPrice: e.target.value })}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Max Price (₹/mo)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draftFilters.maxPrice}
                  onChange={(e) => setDraftFilters({ ...draftFilters, maxPrice: e.target.value })}
                  placeholder="25000"
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Minimum Rating
                </label>
                <select
                  value={draftFilters.rating}
                  onChange={(e) => setDraftFilters({ ...draftFilters, rating: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                >
                  <option value="">Any rating</option>
                  <option value="4">4.0+ stars</option>
                  <option value="3">3.0+ stars</option>
                  <option value="2">2.0+ stars</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
                  Search Radius
                </label>
                <select
                  value={draftFilters.radiusKm}
                  onChange={(e) => setDraftFilters({ ...draftFilters, radiusKm: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-800 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
                >
                  <option value="3">Within 3 km</option>
                  <option value="5">Within 5 km</option>
                  <option value="10">Within 10 km</option>
                  <option value="25">Within 25 km</option>
                  <option value="50">Within 50 km</option>
                </select>
              </div>
            </div>

            {/* Availability Toggle & Quick Geo Presets */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2.5 cursor-pointer text-sm font-medium text-surface-700 dark:text-surface-200">
                <input
                  type="checkbox"
                  checked={Boolean(draftFilters.available)}
                  onChange={(e) => setDraftFilters({ ...draftFilters, available: e.target.checked })}
                  className="w-4 h-4 rounded border-surface-300 text-primary-600 focus:ring-primary-500"
                />
                Show hostels with available beds only
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-surface-500">Nearby Hub:</span>
                {CITY_COORDS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        lat: String(preset.lat),
                        lng: String(preset.lng),
                        sort: 'distance',
                      }))
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      String(draftFilters.lat) === String(preset.lat)
                        ? 'border-primary-600 bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:border-surface-400'
                    }`}
                  >
                    {preset.label} Center
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-surface-600 dark:text-surface-300 mb-2">
                Amenities
              </p>
              <div className="flex flex-wrap gap-2">
                {AMENITY_KEYS.map((key) => {
                  const meta = getAmenityMeta(key);
                  const Icon = meta.icon;
                  const selected = draftFilters.amenities.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleAmenity(key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        selected
                          ? 'bg-primary-600 border-primary-600 text-white'
                          : 'bg-surface-50 dark:bg-surface-800 border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-300 hover:border-surface-400'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {meta.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-surface-100 dark:border-surface-800">
              <Button variant="outline" size="sm" onClick={() => setShowFilters(false)}>
                Close
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  if (
                    draftFilters.minPrice &&
                    draftFilters.maxPrice &&
                    Number(draftFilters.minPrice) > Number(draftFilters.maxPrice)
                  ) {
                    toast.error('Min price cannot exceed max price');
                    return;
                  }
                  setShowFilters(false);
                  applyAndFetch({ ...draftFilters, search: searchInput.trim(), page: 1 });
                }}
              >
                Apply Filters
              </Button>
            </div>
          </div>
        )}

        {/* Active Filter Chips */}
        {activeFilterCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-5">
            {hasGeo && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-50 dark:bg-primary-900/30 border border-primary-200 dark:border-primary-800 text-primary-700 dark:text-primary-300 text-xs font-semibold">
                Within {urlFilters.radiusKm || 10} km of selected point
                <button
                  type="button"
                  aria-label="Remove location filter"
                  onClick={() =>
                    applyAndFetch({
                      ...urlFilters,
                      lat: '',
                      lng: '',
                      sort: urlFilters.sort === 'distance' ? '-rating' : urlFilters.sort,
                      page: 1,
                    })
                  }
                >
                  <HiOutlineX className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
            {urlFilters.city && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium">
                City: {urlFilters.city}
                <button
                  type="button"
                  aria-label="Remove city filter"
                  onClick={() => applyAndFetch({ ...urlFilters, city: '', page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {urlFilters.locality && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium">
                Locality: {urlFilters.locality}
                <button
                  type="button"
                  aria-label="Remove locality filter"
                  onClick={() => applyAndFetch({ ...urlFilters, locality: '', page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {urlFilters.type && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium capitalize">
                Type: {urlFilters.type}
                <button
                  type="button"
                  aria-label="Remove type filter"
                  onClick={() => applyAndFetch({ ...urlFilters, type: '', page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {urlFilters.roomType && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium capitalize">
                Room: {urlFilters.roomType}
                <button
                  type="button"
                  aria-label="Remove room type filter"
                  onClick={() => applyAndFetch({ ...urlFilters, roomType: '', page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {(urlFilters.minPrice || urlFilters.maxPrice) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium">
                Price: ₹{urlFilters.minPrice || '0'} – ₹{urlFilters.maxPrice || 'Any'}
                <button
                  type="button"
                  aria-label="Remove price filter"
                  onClick={() => applyAndFetch({ ...urlFilters, minPrice: '', maxPrice: '', page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {urlFilters.rating && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium">
                {urlFilters.rating}+ Stars
                <button
                  type="button"
                  aria-label="Remove rating filter"
                  onClick={() => applyAndFetch({ ...urlFilters, rating: '', page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {urlFilters.available && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium">
                Available beds only
                <button
                  type="button"
                  aria-label="Remove availability filter"
                  onClick={() => applyAndFetch({ ...urlFilters, available: false, page: 1 })}
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            )}
            {urlFilters.amenities.map((a) => (
              <span
                key={a}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-medium"
              >
                {getAmenityMeta(a).shortLabel}
                <button
                  type="button"
                  aria-label={`Remove ${a} filter`}
                  onClick={() =>
                    applyAndFetch({
                      ...urlFilters,
                      amenities: urlFilters.amenities.filter((x) => x !== a),
                      page: 1,
                    })
                  }
                >
                  <HiOutlineX className="w-3.5 h-3.5 text-surface-500" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Error Banner */}
        {errorMsg && (
          <Alert variant="error" className="mb-6">
            <div className="flex items-center justify-between gap-4">
              <span>{errorMsg}</span>
              <Button size="sm" variant="outline" onClick={() => loadResults(urlFilters)}>
                Retry
              </Button>
            </div>
          </Alert>
        )}

        {/* Results Meta */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <p className="text-sm text-surface-600 dark:text-surface-400">
            {loading ? 'Loading hostels...' : `${total} ${total === 1 ? 'hostel' : 'hostels'} found`}
          </p>
          {user && (activeFilterCount > 0 || urlFilters.search) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSaveSearchName(
                  urlFilters.city || urlFilters.locality || urlFilters.search || 'My Hostel Search'
                );
                setSaveModalOpen(true);
              }}
            >
              <HiOutlineBookmark className="w-4 h-4" />
              Save Search
            </Button>
          )}
        </div>

        {/* Results Area */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {[...Array(8)].map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : hostels.length === 0 ? (
          <EmptyState
            icon={HiOutlineOfficeBuilding}
            title="No hostels match your filters"
            description="Try widening your budget or search radius, clearing some amenities, or searching another locality."
            actionLabel="Clear Filters"
            action={clearFilters}
          />
        ) : urlFilters.view === 'map' ? (
          <HostelMap
            hostels={hostels}
            center={mapCenter}
            radiusKm={hasGeo ? Number(urlFilters.radiusKm || 10) : null}
            heightClass="h-[560px]"
          />
        ) : urlFilters.view === 'split' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
              {hostels.map((hostel) => (
                <HostelCard
                  key={hostel._id}
                  hostel={hostel}
                  initialFavorited={favoriteIds.has(hostel._id)}
                />
              ))}
            </div>
            <div className="lg:col-span-5 lg:sticky lg:top-24">
              <HostelMap
                hostels={hostels}
                center={mapCenter}
                radiusKm={hasGeo ? Number(urlFilters.radiusKm || 10) : null}
                heightClass="h-[540px]"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {hostels.map((hostel) => (
              <HostelCard
                key={hostel._id}
                hostel={hostel}
                initialFavorited={favoriteIds.has(hostel._id)}
              />
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <Pagination
            currentPage={urlFilters.page}
            totalPages={totalPages}
            onPageChange={(page) => applyAndFetch({ ...urlFilters, page })}
            className="mt-10"
          />
        )}
      </div>

      {/* Floating Compare Tray */}
      {compareIds.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-xl rounded-2xl bg-surface-900 text-white px-5 py-3.5 shadow-2xl border border-surface-700 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm">
            <HiOutlineScale className="w-5 h-5 text-primary-400 shrink-0" />
            <span>
              <strong>{compareIds.length}</strong> of 3 hostels selected for comparison
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={clearCompareIds}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-surface-300 hover:text-white hover:bg-surface-800"
            >
              Clear
            </button>
            <Link
              to={`/compare?ids=${compareIds.join(',')}`}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                compareIds.length >= 2
                  ? 'bg-primary-600 hover:bg-primary-500 text-white'
                  : 'bg-surface-700 text-surface-300'
              }`}
            >
              Compare Now
            </Link>
          </div>
        </div>
      )}

      <Modal
        isOpen={saveModalOpen}
        onClose={() => !savingSearch && setSaveModalOpen(false)}
        title="Save Search Preferences"
        size="sm"
      >
        <form onSubmit={handleSaveSearch} className="space-y-4">
          <Input
            label="Search Label"
            required
            minLength={2}
            maxLength={80}
            value={saveSearchName}
            onChange={(e) => setSaveSearchName(e.target.value)}
            placeholder="e.g. Pune Boys WiFi Under 8k"
          />
          <div className="flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveModalOpen(false)}
              disabled={savingSearch}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={savingSearch}>
              Save Preferences
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default SearchResults;
