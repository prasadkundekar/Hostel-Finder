import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HiOutlineHeart } from 'react-icons/hi';
import { favoriteService } from '../services/favoriteService';
import HostelCard from '../components/hostel/HostelCard';
import { CardSkeleton, EmptyState, Alert } from '../components/common';

const Favorites = () => {
  const queryClient = useQueryClient();

  const { data: favorites = [], isLoading, error } = useQuery({
    queryKey: ['favorites', 'my'],
    queryFn: async () => {
      const { data } = await favoriteService.getMy();
      return data.favorites || [];
    },
  });

  const handleFavoriteChange = (hostelId, isFavorited) => {
    if (!isFavorited) {
      queryClient.setQueryData(['favorites', 'my'], (prev = []) =>
        prev.filter((f) => f.hostel?._id !== hostelId)
      );
    }
  };

  const errorMsg = error?.response?.data?.message || (error ? 'Unable to load saved hostels.' : '');

  return (
    <div className="min-h-screen pt-20 pb-16 bg-surface-50 dark:bg-surface-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="mb-8">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
            Saved Hostels
          </h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
            Properties you shortlisted while browsing HostelHub.
          </p>
        </div>

        {errorMsg && (
          <Alert variant="error" className="mb-6">
            {errorMsg}
          </Alert>
        )}

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {[...Array(4)].map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : favorites.length === 0 ? (
          <EmptyState
            icon={HiOutlineHeart}
            title="No saved hostels yet"
            description="Tap the heart icon on any hostel card to save it here for quick access later."
            actionLabel="Explore Hostels"
            actionPath="/search"
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {favorites.map((f) => (
              <HostelCard
                key={f._id}
                hostel={f.hostel}
                initialFavorited={true}
                onFavoriteChange={handleFavoriteChange}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Favorites;
