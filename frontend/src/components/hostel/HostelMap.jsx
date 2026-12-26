import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import { HiStar, HiOutlineLocationMarker } from 'react-icons/hi';
import { resolveHostelImage, handleImageError } from '../../utils/media';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const DEFAULT_CENTER = [18.5204, 73.8567];

const MapViewportController = ({ points, center, zoom }) => {
  const map = useMap();

  useEffect(() => {
    if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
      if (points.length <= 1) {
        map.setView([center.lat, center.lng], zoom || 14, { animate: true });
        return;
      }
    }

    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], zoom || 14, { animate: true });
      return;
    }

    if (points.length > 1) {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
      if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
        bounds.extend([center.lat, center.lng]);
      }
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
  }, [map, points, center, zoom]);

  return null;
};

const HostelMap = ({
  hostels = [],
  center = null,
  radiusKm = null,
  zoom = 12,
  heightClass = 'h-[420px]',
  onSelectHostel,
}) => {
  const mappableHostels = useMemo(
    () =>
      (hostels || []).filter((h) => {
        const lat = Number(h?.address?.coordinates?.lat);
        const lng = Number(h?.address?.coordinates?.lng);
        return Number.isFinite(lat) && Number.isFinite(lng);
      }),
    [hostels]
  );

  const points = useMemo(
    () =>
      mappableHostels.map((h) => ({
        lat: Number(h.address.coordinates.lat),
        lng: Number(h.address.coordinates.lng),
      })),
    [mappableHostels]
  );

  const initialCenter = useMemo(() => {
    if (center && Number.isFinite(Number(center.lat)) && Number.isFinite(Number(center.lng))) {
      return [Number(center.lat), Number(center.lng)];
    }
    if (points.length > 0) {
      return [points[0].lat, points[0].lng];
    }
    return DEFAULT_CENTER;
  }, [center, points]);

  const parsedCenter =
    center && Number.isFinite(Number(center.lat)) && Number.isFinite(Number(center.lng))
      ? { lat: Number(center.lat), lng: Number(center.lng) }
      : null;

  return (
    <div className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-surface-200 dark:border-surface-800 bg-surface-100 dark:bg-surface-900 relative`}>
      <MapContainer
        center={initialCenter}
        zoom={zoom}
        scrollWheelZoom={false}
        className="w-full h-full z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapViewportController points={points} center={parsedCenter} zoom={zoom} />

        {parsedCenter && radiusKm && Number(radiusKm) > 0 && (
          <Circle
            center={[parsedCenter.lat, parsedCenter.lng]}
            radius={Number(radiusKm) * 1000}
            pathOptions={{
              color: '#4f46e5',
              fillColor: '#4f46e5',
              fillOpacity: 0.08,
              weight: 1.5,
            }}
          />
        )}

        {mappableHostels.map((hostel) => {
          const lat = Number(hostel.address.coordinates.lat);
          const lng = Number(hostel.address.coordinates.lng);
          const startingPrice =
            hostel.startingPrice ||
            (hostel.roomTypes?.length ? Math.min(...hostel.roomTypes.map((r) => r.price)) : 0);

          return (
            <Marker
              key={hostel._id}
              position={[lat, lng]}
              eventHandlers={{
                click: () => onSelectHostel?.(hostel),
              }}
            >
              <Popup minWidth={220} maxWidth={260}>
                <div className="space-y-2 py-0.5">
                  <img
                    src={resolveHostelImage(hostel.images?.[0])}
                    alt={hostel.name}
                    onError={handleImageError}
                    className="w-full h-24 object-cover rounded-lg"
                  />
                  <div>
                    <h4 className="font-semibold text-sm text-surface-900 leading-snug">
                      {hostel.name}
                    </h4>
                    <p className="text-xs text-surface-500 flex items-center gap-1 mt-0.5">
                      <HiOutlineLocationMarker className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {hostel.address?.street}, {hostel.address?.city}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-surface-100">
                    <span className="font-bold text-surface-900">
                      ₹{startingPrice.toLocaleString()}/mo
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-surface-700 font-medium">
                      <HiStar className="w-3.5 h-3.5 text-amber-500" />
                      {hostel.rating ? hostel.rating.toFixed(1) : 'New'}
                    </span>
                  </div>
                  {typeof hostel.distanceKm === 'number' && (
                    <p className="text-[11px] font-medium text-primary-600">
                      {hostel.distanceKm} km from selected point
                    </p>
                  )}
                  <Link
                    to={`/hostel/${hostel._id}`}
                    className="block w-full text-center py-1.5 rounded-lg bg-primary-600 text-white text-xs font-semibold hover:bg-primary-700"
                  >
                    View Details
                  </Link>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
};

export default HostelMap;

