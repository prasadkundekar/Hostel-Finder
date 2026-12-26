import { useState } from 'react';
import {
  HiOutlinePlus,
  HiOutlineTrash,
  HiOutlineUpload,
  HiOutlineX,
} from 'react-icons/hi';
import { hostelService, ownerService } from '../../services';
import { getAmenityMeta } from '../../utils/amenities';
import { resolveHostelImage, handleImageError } from '../../utils/media';
import { Modal, Button, Input, Alert } from '../common';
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
  'water_purifier',
  'tv',
  'refrigerator',
  'hot_water',
  'attached_bathroom',
  'study_room',
  'medical',
];

const CITY_PRESETS = {
  Pune: { state: 'Maharashtra', lat: '18.5204', lng: '73.8567' },
  Mumbai: { state: 'Maharashtra', lat: '19.076', lng: '72.8777' },
  Bangalore: { state: 'Karnataka', lat: '12.9716', lng: '77.5946' },
  Delhi: { state: 'Delhi', lat: '28.6139', lng: '77.209' },
  Hyderabad: { state: 'Telangana', lat: '17.385', lng: '78.4867' },
};

const buildInitialForm = (hostel) => ({
  name: hostel?.name || '',
  type: hostel?.type || 'coed',
  description: hostel?.description || '',
  street: hostel?.address?.street || '',
  city: hostel?.address?.city || '',
  state: hostel?.address?.state || '',
  pincode: hostel?.address?.pincode || '',
  lat: hostel?.address?.coordinates?.lat !== undefined ? String(hostel.address.coordinates.lat) : '',
  lng: hostel?.address?.coordinates?.lng !== undefined ? String(hostel.address.coordinates.lng) : '',
  contactPhone: hostel?.contactPhone || '',
  contactEmail: hostel?.contactEmail || '',
  totalBeds: hostel?.totalBeds !== undefined ? String(hostel.totalBeds) : '20',
  amenities: hostel?.amenities || ['wifi', 'cctv'],
  images: hostel?.images || [],
  roomTypes:
    hostel?.roomTypes?.length > 0
      ? hostel.roomTypes.map((r) => ({
          type: r.type,
          price: String(r.price),
          capacity: String(r.capacity),
          available: String(r.available),
        }))
      : [{ type: 'double', price: '7500', capacity: '2', available: '5' }],
  rulesText: (hostel?.rules || []).join('\n'),
  collegesText: (hostel?.nearbyColleges || [])
    .map((c) => (c.distance ? `${c.name} - ${c.distance}` : c.name))
    .join('\n'),
});

const PropertyFormModal = ({ isOpen, onClose, initialHostel = null, onSaved }) => {
  const isEditing = Boolean(initialHostel?._id);
  const [form, setForm] = useState(() => buildInitialForm(initialHostel));
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleFileUpload = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    setErrorMsg('');
    try {
      const { data } = await ownerService.uploadImages(files);
      setForm((prev) => ({
        ...prev,
        images: [...prev.images, ...(data.images || [])].slice(0, 15),
      }));
      toast.success(`${data.images?.length || 0} image(s) uploaded`);
    } catch (err) {
      const msg = err.response?.data?.message || 'Image upload failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    if (!/^https?:\/\/.+|^\/uploads\/.+/.test(trimmed)) {
      toast.error('Please enter a valid http(s) URL or uploaded /uploads path');
      return;
    }
    setForm((prev) => ({ ...prev, images: [...prev.images, trimmed].slice(0, 15) }));
    setImageUrlInput('');
  };

  const toggleAmenity = (key) => {
    setForm((prev) => ({
      ...prev,
      amenities: prev.amenities.includes(key)
        ? prev.amenities.filter((a) => a !== key)
        : [...prev.amenities, key],
    }));
  };

  const addRoomType = () => {
    const usedTypes = form.roomTypes.map((r) => r.type);
    const nextType = ['single', 'double', 'triple', 'dormitory'].find(
      (t) => !usedTypes.includes(t)
    ) || 'single';
    const capacityDefaults = { single: '1', double: '2', triple: '3', dormitory: '6' };
    setForm((prev) => ({
      ...prev,
      roomTypes: [
        ...prev.roomTypes,
        { type: nextType, price: '8000', capacity: capacityDefaults[nextType], available: '3' },
      ],
    }));
  };

  const updateRoomRow = (idx, field, value) => {
    setForm((prev) => ({
      ...prev,
      roomTypes: prev.roomTypes.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
    }));
  };

  const removeRoomRow = (idx) => {
    if (form.roomTypes.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      roomTypes: prev.roomTypes.filter((_, i) => i !== idx),
    }));
  };

  const applyCityPreset = (city) => {
    const preset = CITY_PRESETS[city];
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      city,
      state: preset.state,
      lat: preset.lat,
      lng: preset.lng,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    const payload = {
      name: form.name.trim(),
      type: form.type,
      description: form.description.trim(),
      address: {
        street: form.street.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        pincode: form.pincode.trim(),
        coordinates: {
          lat: Number(form.lat),
          lng: Number(form.lng),
        },
      },
      images: form.images,
      amenities: form.amenities,
      roomTypes: form.roomTypes.map((r) => ({
        type: r.type,
        price: Number(r.price),
        capacity: Number(r.capacity),
        available: Number(r.available),
      })),
      totalBeds: Number(form.totalBeds) || 0,
      rules: form.rulesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      nearbyColleges: form.collegesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, distance] = line.split('-').map((s) => s.trim());
          return { name, distance: distance || '' };
        }),
      ...(form.contactPhone.trim() ? { contactPhone: form.contactPhone.trim() } : {}),
      ...(form.contactEmail.trim() ? { contactEmail: form.contactEmail.trim() } : {}),
    };

    try {
      const res = isEditing
        ? await hostelService.update(initialHostel._id, payload)
        : await hostelService.create(payload);

      toast.success(
        isEditing
          ? 'Property updated successfully'
          : 'Property created! Pending admin approval before public listing.'
      );
      onSaved?.(res.data.hostel, isEditing);
      onClose?.();
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        'Unable to save property';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !submitting && onClose?.()}
      title={isEditing ? `Edit ${initialHostel.name}` : 'List New Hostel Property'}
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6 max-h-[75vh] overflow-y-auto pr-1">
        {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

        {/* Basic Info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <Input
              label="Property Name"
              required
              minLength={2}
              maxLength={100}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Scholar Nest Residency"
            />
          </div>
          <div>
            <label
              htmlFor="hostel-type-select"
              className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5"
            >
              Hostel Type
            </label>
            <select
              id="hostel-type-select"
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none"
            >
              <option value="coed">Co-ed</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="hostel-description"
            className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5"
          >
            Description
          </label>
          <textarea
            id="hostel-description"
            required
            minLength={10}
            maxLength={2000}
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Describe room comfort, meal plans, security, and nearby transit..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm text-surface-900 dark:text-white focus:border-primary-600 focus:outline-none resize-none"
          />
        </div>

        {/* Address & Geo Coordinates */}
        <div className="space-y-3 p-4 rounded-xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-surface-900 dark:text-white">
              Address &amp; Map Coordinates
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(CITY_PRESETS).map((city) => (
                <button
                  key={city}
                  type="button"
                  onClick={() => applyCityPreset(city)}
                  className="px-2 py-1 rounded-md text-xs font-medium bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:border-primary-500"
                >
                  {city}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Street / Locality"
              required
              value={form.street}
              onChange={(e) => setForm({ ...form, street: e.target.value })}
              placeholder="e.g. 24 FC Road, Shivajinagar"
            />
            <Input
              label="City"
              required
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="Pune"
            />
            <Input
              label="State"
              required
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              placeholder="Maharashtra"
            />
            <Input
              label="Pincode"
              required
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
              placeholder="411004"
            />
            <Input
              label="Latitude"
              type="number"
              step="any"
              required
              value={form.lat}
              onChange={(e) => setForm({ ...form, lat: e.target.value })}
              placeholder="18.5204"
            />
            <Input
              label="Longitude"
              type="number"
              step="any"
              required
              value={form.lng}
              onChange={(e) => setForm({ ...form, lng: e.target.value })}
              placeholder="73.8567"
            />
          </div>
        </div>

        {/* Images */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-bold text-surface-900 dark:text-white">
              Property Photos ({form.images.length}/15)
            </label>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs font-semibold cursor-pointer hover:bg-primary-100">
              <HiOutlineUpload className="w-4 h-4" />
              {uploading ? 'Uploading...' : 'Upload Images (JPEG/PNG/WebP)'}
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                disabled={uploading}
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex gap-2">
            <input
              type="url"
              value={imageUrlInput}
              onChange={(e) => setImageUrlInput(e.target.value)}
              placeholder="Or paste image URL (https://...)"
              className="flex-1 px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs focus:border-primary-600 focus:outline-none"
            />
            <Button type="button" variant="outline" size="sm" onClick={handleAddImageUrl}>
              Add URL
            </Button>
          </div>

          {form.images.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
              {form.images.map((img, i) => (
                <div
                  key={`${img}-${i}`}
                  className="relative aspect-[4/3] rounded-xl overflow-hidden border border-surface-200 dark:border-surface-700 group"
                >
                  <img
                    src={resolveHostelImage(img)}
                    alt={`Property ${i + 1}`}
                    onError={handleImageError}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label="Remove image"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        images: prev.images.filter((_, idx) => idx !== i),
                      }))
                    }
                    className="absolute top-1 right-1 p-1 rounded-full bg-surface-950/75 text-white hover:bg-red-600"
                  >
                    <HiOutlineX className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Room Types */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-surface-900 dark:text-white">
              Room Types &amp; Availability
            </h3>
            <Button type="button" variant="outline" size="sm" onClick={addRoomType}>
              <HiOutlinePlus className="w-4 h-4" /> Add Room Type
            </Button>
          </div>

          <div className="space-y-2.5">
            {form.roomTypes.map((room, idx) => (
              <div
                key={idx}
                className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end p-3 rounded-xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200 dark:border-surface-700"
              >
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-300 mb-1">
                    Type
                  </label>
                  <select
                    value={room.type}
                    onChange={(e) => updateRoomRow(idx, 'type', e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs"
                  >
                    <option value="single">Single</option>
                    <option value="double">Double</option>
                    <option value="triple">Triple</option>
                    <option value="dormitory">Dormitory</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-300 mb-1">
                    Price (₹/mo)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={room.price}
                    onChange={(e) => updateRoomRow(idx, 'price', e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-300 mb-1">
                    Capacity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={room.capacity}
                    onChange={(e) => updateRoomRow(idx, 'capacity', e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-300 mb-1">
                    Available
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    required
                    value={room.available}
                    onChange={(e) => updateRoomRow(idx, 'available', e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={form.roomTypes.length <= 1}
                    onClick={() => removeRoomRow(idx)}
                    aria-label="Remove room row"
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-30"
                  >
                    <HiOutlineTrash className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Contact & Total Beds */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            label="Total Beds"
            type="number"
            min={0}
            value={form.totalBeds}
            onChange={(e) => setForm({ ...form, totalBeds: e.target.value })}
          />
          <Input
            label="Contact Phone"
            value={form.contactPhone}
            onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
            placeholder="9876543210"
          />
          <Input
            label="Contact Email"
            type="email"
            value={form.contactEmail}
            onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
            placeholder="manager@hostel.com"
          />
        </div>

        {/* Amenities */}
        <div>
          <p className="text-sm font-bold text-surface-900 dark:text-white mb-2">Amenities</p>
          <div className="flex flex-wrap gap-2">
            {AMENITY_KEYS.map((key) => {
              const meta = getAmenityMeta(key);
              const Icon = meta.icon;
              const selected = form.amenities.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleAmenity(key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    selected
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'bg-surface-50 dark:bg-surface-800 border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Rules & Colleges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
              House Rules (one per line)
            </label>
            <textarea
              rows={3}
              value={form.rulesText}
              onChange={(e) => setForm({ ...form, rulesText: e.target.value })}
              placeholder="No smoking indoors&#10;Gate closes at 10 PM"
              className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs focus:border-primary-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1.5">
              Nearby Colleges (Name - Distance per line)
            </label>
            <textarea
              rows={3}
              value={form.collegesText}
              onChange={(e) => setForm({ ...form, collegesText: e.target.value })}
              placeholder="COEP Pune - 1.5 km&#10;FC College - 2 km"
              className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs focus:border-primary-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-surface-200 dark:border-surface-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" isLoading={submitting}>
            {isEditing ? 'Save Changes' : 'Create Property'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default PropertyFormModal;

