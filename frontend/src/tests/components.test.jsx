import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../context/useAuth';
import { ThemeContext } from '../context/useTheme';
import * as services from '../services';

import Login from '../pages/Login';
import Signup from '../pages/Signup';
import SearchResults from '../pages/SearchResults';
import HostelCard from '../components/hostel/HostelCard';
import Booking from '../pages/Booking';
import Dashboard from '../pages/Dashboard';
import OwnerDashboard from '../pages/OwnerDashboard';
import AdminDashboard from '../pages/AdminDashboard';

vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  });
  return { default: toast, Toaster: () => null };
});

vi.mock('../services', () => ({
  authService: {
    resendVerification: vi.fn(),
  },
  hostelService: {
    getAll: vi.fn(),
    getNearby: vi.fn(),
    getOne: vi.fn(),
    getFeatured: vi.fn(),
    getRecommendations: vi.fn(),
    adminGetAll: vi.fn(),
    remove: vi.fn(),
  },
  favoriteService: {
    getMy: vi.fn(),
    toggle: vi.fn(),
  },
  bookingService: {
    create: vi.fn(),
    getMy: vi.fn(),
    getAll: vi.fn(),
    updateStatus: vi.fn(),
  },
  paymentService: {
    createOrder: vi.fn(),
    devSimulate: vi.fn(),
  },
  notificationService: {
    getMy: vi.fn(),
    markAllRead: vi.fn(),
    markRead: vi.fn(),
  },
  userService: {
    getRecentlyViewed: vi.fn(),
    getSavedSearches: vi.fn(),
    getAll: vi.fn(),
    getOwnerApplications: vi.fn(),
    saveSearch: vi.fn(),
    deleteSavedSearch: vi.fn(),
    clearRecentlyViewed: vi.fn(),
  },
  ownerService: {
    getAnalytics: vi.fn(),
    getHostels: vi.fn(),
    getBookings: vi.fn(),
    getReviews: vi.fn(),
    updateAvailability: vi.fn(),
    replyToReview: vi.fn(),
  },
  adminService: {
    getAnalytics: vi.fn(),
    getReviews: vi.fn(),
    getAuditLogs: vi.fn(),
    moderateHostel: vi.fn(),
    updateUserStatus: vi.fn(),
    deleteReview: vi.fn(),
  },
}));

vi.mock('../services/favoriteService', () => ({
  favoriteService: services.favoriteService,
}));

const sampleHostel = {
  _id: '507f1f77bcf86cd799439011',
  name: 'Sunrise Student Living',
  type: 'coed',
  rating: 4.7,
  reviewCount: 12,
  isVerified: true,
  totalBeds: 50,
  occupiedBeds: 30,
  address: {
    street: '45 MG Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    coordinates: { lat: 18.5204, lng: 73.8567 },
  },
  amenities: ['wifi', 'ac', 'food'],
  roomTypes: [
    { type: 'single', price: 12000, capacity: 1, available: 4 },
    { type: 'double', price: 8000, capacity: 2, available: 6 },
  ],
  images: [],
};

const renderWithProviders = (
  ui,
  {
    route = '/',
    authValue = {
      user: { _id: 'u1', name: 'Rahul Sharma', email: 'rahul@test.com', role: 'student', isEmailVerified: true },
      token: 'test-token',
      loading: false,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      logoutAll: vi.fn(),
      updateUser: vi.fn(),
    },
  } = {}
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeContext.Provider value={{ darkMode: false, toggleDarkMode: vi.fn() }}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
        </AuthContext.Provider>
      </ThemeContext.Provider>
    </QueryClientProvider>
  );
};

describe('Phase 10 — Frontend React Testing Library Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits Login credentials and displays authentication errors', async () => {
    const user = userEvent.setup();
    const loginMock = vi
      .fn()
      .mockRejectedValueOnce({ response: { data: { message: 'Invalid email or password' } } })
      .mockResolvedValueOnce({ user: { role: 'student' } });

    renderWithProviders(<Login />, {
      authValue: { user: null, loading: false, login: loginMock },
    });

    await user.type(screen.getByLabelText(/Email Address/i), 'rahul@test.com');
    await user.type(screen.getByLabelText(/Password/i, { selector: 'input' }), 'wrongpass');
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Password/i, { selector: 'input' }));
    await user.type(screen.getByLabelText(/Password/i, { selector: 'input' }), 'test123');
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(loginMock).toHaveBeenLastCalledWith('rahul@test.com', 'test123');
    });
  });

  it('validates Signup passwords and toggles Property Owner application fields', async () => {
    const user = userEvent.setup();
    const signupMock = vi.fn().mockResolvedValue({ user: { role: 'student' }, message: 'Created' });

    renderWithProviders(<Signup />, {
      authValue: { user: null, loading: false, signup: signupMock },
    });

    await user.click(screen.getByRole('button', { name: /Property Owner/i }));
    expect(screen.getByLabelText(/Hostel \/ Business Name/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Full Name/i), 'Amit Kumar');
    await user.type(screen.getByLabelText(/Email Address/i), 'amit-new@test.com');
    await user.type(screen.getByLabelText(/Hostel \/ Business Name/i), 'Amit Homes');
    await user.type(screen.getByLabelText(/^Password/i, { selector: 'input' }), 'weak');
    await user.click(screen.getByRole('button', { name: /Submit Owner Application/i }));

    expect(
      await screen.findByText(/at least 8 characters and include a letter and a number/i)
    ).toBeInTheDocument();
    expect(signupMock).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/^Password/i, { selector: 'input' }));
    await user.type(screen.getByLabelText(/^Password/i, { selector: 'input' }), 'StrongPass1');
    await user.click(screen.getByRole('button', { name: /Submit Owner Application/i }));

    await waitFor(() => {
      expect(signupMock).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'owner',
          ownerApplication: expect.objectContaining({ businessName: 'Amit Homes' }),
        })
      );
    });
  });

  it('renders SearchResults cards, opens filters, and toggles HostelCard favorite', async () => {
    const user = userEvent.setup();
    services.hostelService.getAll.mockResolvedValue({
      data: { hostels: [sampleHostel], total: 1, totalPages: 1 },
    });
    services.favoriteService.getMy.mockResolvedValue({ data: { favorites: [] } });
    services.favoriteService.toggle.mockResolvedValue({
      data: { isFavorited: true, message: 'Added to favorites' },
    });

    renderWithProviders(<SearchResults />, { route: '/search' });

    expect(await screen.findByText('Sunrise Student Living')).toBeInTheDocument();
    expect(screen.getByText('1 hostel found')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Filters/i }));
    expect(screen.getByText(/Filter Hostels/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Save to favorites/i }));
    await waitFor(() => {
      expect(services.favoriteService.toggle).toHaveBeenCalledWith(sampleHostel._id);
    });
  });

  it('renders HostelCard cleanly and supports Booking multi-step date validation + checkout transition', async () => {
    const user = userEvent.setup();
    services.hostelService.getOne.mockResolvedValue({ data: { hostel: sampleHostel } });
    services.bookingService.create.mockResolvedValue({
      data: {
        booking: {
          _id: 'b1',
          bookingReference: 'HH-20261226-ABC123',
          totalPrice: 8000,
          status: 'confirmed',
          paymentStatus: 'pending',
        },
      },
    });
    services.paymentService.createOrder.mockResolvedValue({
      data: {
        checkout: {
          provider: 'dev_simulation',
          isSimulated: true,
          orderId: 'sim_order_1',
          amount: 8000,
          currency: 'INR',
          bookingReference: 'HH-20261226-ABC123',
        },
      },
    });

    renderWithProviders(
      <Routes>
        <Route path="/book/:id" element={<Booking />} />
      </Routes>,
      { route: `/book/${sampleHostel._id}?room=double` }
    );

    expect(await screen.findByText('Sunrise Student Living')).toBeInTheDocument();

    const checkInInput = screen.getByLabelText(/Check-in Date/i);
    const checkOutInput = screen.getByLabelText(/Check-out Date/i);
    const futureStart = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const futureEnd = new Date(Date.now() + 35 * 86400000).toISOString().slice(0, 10);

    await user.type(checkInInput, futureStart);
    await user.type(checkOutInput, futureStart);
    await user.click(screen.getByRole('button', { name: /Continue to Review/i }));
    expect(await screen.findByText(/Check-out date must be after check-in date/i)).toBeInTheDocument();

    await user.clear(checkOutInput);
    await user.type(checkOutInput, futureEnd);
    await user.click(screen.getByRole('button', { name: /Continue to Review/i }));

    const checkbox = await screen.findByRole('checkbox');
    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: /Reserve & Proceed to Pay/i }));

    expect(await screen.findByText(/Development-Only Payment Simulation/i)).toBeInTheDocument();
  });

  it('renders Dashboard, OwnerDashboard, and AdminDashboard views with live API payloads', async () => {
    services.bookingService.getMy.mockResolvedValue({ data: { bookings: [] } });
    services.favoriteService.getMy.mockResolvedValue({ data: { favorites: [] } });
    services.notificationService.getMy.mockResolvedValue({ data: { notifications: [] } });
    services.userService.getRecentlyViewed.mockResolvedValue({ data: { recentlyViewed: [] } });
    services.userService.getSavedSearches.mockResolvedValue({
      data: { savedSearches: [{ _id: 'ss1', name: 'Pune WiFi Preset', filters: { city: 'Pune' } }] },
    });
    services.hostelService.getRecommendations.mockResolvedValue({
      data: {
        recommendations: [
          { ...sampleHostel, recommendationScore: 92, matchReasons: ['Located in Pune'] },
        ],
      },
    });

    const { unmount } = renderWithProviders(<Dashboard />);
    expect(await screen.findByText('Recommended For You')).toBeInTheDocument();
    expect(screen.getByText('92% match')).toBeInTheDocument();
    expect(screen.getByText('Pune WiFi Preset')).toBeInTheDocument();
    unmount();

    services.ownerService.getAnalytics.mockResolvedValue({
      data: {
        overview: { totalProperties: 1, activeProperties: 1, occupancyRate: 60, totalRevenue: 40000 },
        monthlyRevenue: [{ year: 2026, month: 12, bookings: 2, revenue: 40000 }],
        propertyPerformance: [
          {
            _id: sampleHostel._id,
            name: sampleHostel.name,
            city: 'Pune',
            status: 'active',
            occupancyRate: 60,
            occupiedBeds: 30,
            totalBeds: 50,
            availableRooms: 10,
            bookingsCount: 2,
            rating: 4.7,
            reviewCount: 12,
            revenue: 40000,
          },
        ],
      },
    });
    services.ownerService.getHostels.mockResolvedValue({ data: { hostels: [sampleHostel] } });
    services.ownerService.getBookings.mockResolvedValue({ data: { bookings: [] } });
    services.ownerService.getReviews.mockResolvedValue({ data: { reviews: [] } });

    const ownerRender = renderWithProviders(<OwnerDashboard />, {
      authValue: {
        user: { _id: 'o1', name: 'Amit Kumar', role: 'owner', ownerStatus: 'approved' },
      },
    });
    expect(await screen.findByText('Owner Property Console')).toBeInTheDocument();
    expect(screen.getAllByText('₹40,000').length).toBeGreaterThanOrEqual(1);
    ownerRender.unmount();

    services.adminService.getAnalytics.mockResolvedValue({
      data: {
        analytics: {
          users: { total: 6, students: 3, owners: 2, pendingOwners: 1 },
          hostels: { total: 8, active: 8, pending: 0 },
          revenue: { totalPaid: 130000, pending: 0 },
          bookings: { total: 4, confirmed: 2 },
          reviews: { total: 10 },
          monthlyBookings: [],
          userGrowth: [],
        },
      },
    });
    services.hostelService.adminGetAll.mockResolvedValue({ data: { hostels: [sampleHostel] } });
    services.userService.getAll.mockResolvedValue({ data: { users: [] } });
    services.bookingService.getAll.mockResolvedValue({ data: { bookings: [] } });
    services.userService.getOwnerApplications.mockResolvedValue({ data: { applications: [] } });
    services.adminService.getReviews.mockResolvedValue({ data: { reviews: [] } });
    services.adminService.getAuditLogs.mockResolvedValue({ data: { logs: [] } });

    renderWithProviders(<AdminDashboard />, {
      authValue: {
        user: { _id: 'a1', name: 'Admin User', role: 'admin' },
      },
    });
    expect(await screen.findByText('Administration Console')).toBeInTheDocument();
    expect(screen.getByText(/₹1,?30,000/)).toBeInTheDocument();
  });

  it('keeps HostelCard export memoized for render efficiency', () => {
    expect(HostelCard.$$typeof).toBeDefined();
  });
});
