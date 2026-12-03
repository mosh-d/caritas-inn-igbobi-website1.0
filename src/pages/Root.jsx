import { Outlet, useLocation } from "react-router-dom";
import { useState, useEffect, useCallback, useRef } from "react";
import { Helmet } from "react-helmet";
import { useWebSocketContext } from "../context/WebSocketContext";
import { localTodayISO } from "../utils/date-utils";
import { useStoredState } from "../utils/stored-state";
import MainNavBar from "../components/shared/MainNavBar";
import axios from "axios";
import SEO from "../components/seo/SEO";
import SafeHelmet from "../components/seo/SafeHelmet";
import SchemaMarkup from "../components/shared/SchemaMarkup";
import { MotionConfig, MotionDiv } from "../components/shared/motion";
import { SERVER_BASE_URL } from "../utils/server-config";
import { BRANCH_ID } from "../utils/branch";

const API_BASE_URL = SERVER_BASE_URL;

export default function RootLayout() {
  const location = useLocation();
  const isHome = location.pathname === "/";

  // Shared state for dates - kept across reloads (utils/stored-state; a date
  // already past is dropped).
  const [checkInDate, setCheckInDate] = useStoredState("checkIn", "", (v) => !v || String(v).slice(0, 10) >= localTodayISO());
  const [checkOutDate, setCheckOutDate] = useStoredState("checkOut", "", (v) => !v || String(v).slice(0, 10) >= localTodayISO());
  const [numberOfRooms, setNumberOfRooms] = useStoredState("rooms", "1");

  // Booking state
  const [roomType, setRoomType] = useStoredState("roomType", "");
  const [roomTypeId, setRoomTypeId] = useStoredState("roomTypeId", null);
  // The room type chosen right now, for fetchAvailableRooms (2026-09-28).
  // The live-update handler below keeps the copy of that function from when
  // the dates last changed, and that copy's own `roomType` is whatever was
  // picked back then - so a guest who changed room type afterwards had the
  // "still on offer?" check run against their old choice.
  const roomTypeRef = useRef(roomType);
  useEffect(() => {
    roomTypeRef.current = roomType;
  }, [roomType]);
  const [totalPayment, setTotalPayment] = useStoredState("total", 0);
  // Breakfast with the booking (owner, 2026-11-19): the guest ticks it on
  // the rooms list or the booking page; it starts ticked. Only matters for a
  // room type with a breakfast price.
  const [withBreakfast, setWithBreakfast] = useStoredState("breakfast", true);
  const [roomPrices, setRoomPrices] = useState({});
  const branchId = BRANCH_ID;
  const [roomTypes, setRoomTypes] = useState([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(true);

  // Validated setter for check-in date
  const handleSetCheckInDate = (date) => {
    const today = localTodayISO();
    const selected = new Date(date);
    const todayDate = new Date(today);

    if (selected < todayDate) {
      setCheckInDate(today);
    } else {
      setCheckInDate(date);
      // If check-out is set and is before or equal to new check-in, adjust it
      if (checkOutDate && new Date(checkOutDate) <= selected) {
        const nextDay = new Date(selected);
        nextDay.setDate(nextDay.getDate() + 1);
        setCheckOutDate(nextDay.toISOString().split("T")[0]);
      }
    }
  };

  // Validated setter for check-out date
  const handleSetCheckOutDate = (date) => {
    const selected = new Date(date);
    const currentCheckIn = checkInDate ? new Date(checkInDate) : new Date();

    if (selected <= currentCheckIn) {
      // Set to the day after check-in
      const nextDay = new Date(currentCheckIn);
      nextDay.setDate(nextDay.getDate() + 1);
      setCheckOutDate(nextDay.toISOString().split("T")[0]);
    } else {
      setCheckOutDate(date);
    }
  };
  const calculateTotalPayment = (roomType, numberOfRooms, breakfast = withBreakfast) => {
    // Find the selected room to get the most up-to-date price
    const selectedRoom = roomTypes.find(
      (room) => room.room_type_name === roomType
    );
    // The room, plus breakfast when the guest wants it - the same sum the
    // server charges (without_breakfast on the booking).
    const pricePerNight = selectedRoom
      ? Number(selectedRoom.base_rate || 0) + (breakfast ? Number(selectedRoom.breakfast_rate || 0) : 0)
      : roomPrices[roomType] || 0;

    // Calculate number of nights, default to 1 if dates aren't set
    const nights =
      checkInDate && checkOutDate
        ? Math.max(
            1,
            Math.ceil(
              (new Date(checkOutDate) - new Date(checkInDate)) /
                (1000 * 60 * 60 * 24)
            )
          )
        : 1;

    // Ensure we have valid numbers for calculation
    const numRooms = Math.max(1, parseInt(numberOfRooms || 1));
    const total = pricePerNight * numRooms * nights;

    // Add a sanity check to prevent unreasonably large numbers
    if (total > 10000000) {
      // If total exceeds 10 million Naira
      console.warn("Suspiciously high total payment calculated:", total);
      return 0; // Return 0 or handle this case appropriately
    }

    return total;
  };

  // Update total payment when room type or number of rooms change
  const updateTotalPayment = (newRoomType, numberOfRoomsToUse, breakfast = withBreakfast) => {
    const rooms =
      numberOfRoomsToUse !== undefined ? numberOfRoomsToUse : numberOfRooms;
    const total = calculateTotalPayment(newRoomType, rooms, breakfast);
    setTotalPayment(total);
    return total;
  };

  // Function to fetch available rooms
  // quiet: a live refresh (below) - the dropdowns stay usable meanwhile.
  const fetchAvailableRooms = async (checkIn, checkOut, { quiet = false } = {}) => {
    try {
      if (!quiet) setIsLoadingRooms(true);
      // Ensure API_BASE_URL doesn't end with a slash to prevent double slashes
      const baseUrl = API_BASE_URL.endsWith("/")
        ? API_BASE_URL.slice(0, -1)
        : API_BASE_URL;
      const response = await axios.post(`${baseUrl}/api/rooms/details`, {
        branch_id: branchId,
        check_in_date: checkIn || checkInDate,
        check_out_date: checkOut || checkOutDate,
      });
      const data = response.data;
      if (data?.room_types?.length) {
        // Only when something changed: a re-render would close a dropdown
        // the guest has open.
        setRoomTypes((prev) => (JSON.stringify(prev) === JSON.stringify(data.room_types) ? prev : data.room_types));

        // Update room prices — includes breakfast (see calculateTotalPayment)
        const prices = {};
        data.room_types.forEach((room) => {
          prices[room.room_type_name] = Number(room.base_rate || 0) + Number(room.breakfast_rate || 0);
        });
        setRoomPrices((prev) => (JSON.stringify(prev) === JSON.stringify(prices) ? prev : prices));

        // Update current room type if it's no longer available
        const chosenType = roomTypeRef.current;
        if (
          chosenType &&
          !data.room_types.some((room) => room.room_type_name === chosenType)
        ) {
          setRoomType("");
          setRoomTypeId(null);
        }
      }
      return data;
    } catch (error) {
      console.error("Error fetching room details:", error);
      throw error;
    } finally {
      if (!quiet) setIsLoadingRooms(false);
    }
  };

  // Fetch room data on component mount (ensures booking page has rooms even without date change)
  useEffect(() => {
    fetchAvailableRooms(checkInDate, checkOutDate);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-fetch room availability when dates change
  useEffect(() => {
    if (checkInDate && checkOutDate) {
      fetchAvailableRooms(checkInDate, checkOutDate);
    }
  }, [checkInDate, checkOutDate, branchId]);

  // Live availability (owner, 2026-11-06: the booking dropdowns blinked and
  // closed by themselves while staff worked in the PMS). Every change at the
  // branch announces rooms_updated - a walk-in alone four times - and each
  // one used to refetch several times over with the dropdowns disabled. Now
  // a burst of announcements is one quiet refetch, 0.6s after the last:
  // nothing is disabled, and nothing re-renders unless the rooms on offer
  // actually changed.
  const fetchRoomsRef = useRef(fetchAvailableRooms);
  useEffect(() => {
    fetchRoomsRef.current = fetchAvailableRooms;
  });
  const liveRefreshTimerRef = useRef(null);
  const handleRoomsUpdated = useCallback(() => {
    clearTimeout(liveRefreshTimerRef.current);
    liveRefreshTimerRef.current = setTimeout(() => {
      fetchRoomsRef.current(undefined, undefined, { quiet: true }).catch(() => {});
    }, 600);
  }, []);
  useEffect(() => () => clearTimeout(liveRefreshTimerRef.current), []);

  // Subscribe to WebSocket updates
  const { subscribe } = useWebSocketContext();
  
  useEffect(() => {
    const unsubscribe = subscribe(handleRoomsUpdated);
    return unsubscribe;
  }, [handleRoomsUpdated, subscribe]);
  // Update total payment when relevant state changes
  useEffect(() => {
    if (roomType && Object.keys(roomPrices).length > 0) {
      updateTotalPayment(roomType, numberOfRooms);
    }
  }, [roomType, numberOfRooms, checkInDate, checkOutDate, roomPrices, withBreakfast]);
  // Update room type and room type ID together
  const handleSetRoomType = (type) => {
    setRoomType(type);
    if (type) {
      const selectedRoom = roomTypes.find(
        (room) => room.room_type_name === type
      );
      if (selectedRoom) {
        setRoomTypeId(selectedRoom.room_type_id);
      }
    } else {
      setRoomTypeId(null);
    }
  };

  const contextValue = {
    checkInDate,
    setCheckInDate: handleSetCheckInDate,
    checkOutDate,
    setCheckOutDate: handleSetCheckOutDate,
    numberOfRooms,
    setNumberOfRooms,
    roomType,
    setRoomType: handleSetRoomType,
    roomTypeId,
    branchId,
    totalPayment,
    withBreakfast,
    setWithBreakfast,
    calculateTotalPayment,
    updateTotalPayment,
    roomTypes,
    isLoadingRooms,
    fetchAvailableRooms,
  };

  // Get current page metadata
  const getPageMetadata = () => {
    const baseUrl = "https://igbobi.caritasinn.com";
    const defaultMetadata = {
      title: "Caritas Inn Igbobi | Luxury Accommodation in Yaba, Lagos",
      description:
        "Caritas Inn Igbobi offers refined comfort just minutes from the University of Lagos - well-appointed rooms, attentive service, and easy access to Igbobi College Road and WAEC Bus-stop.",
      url: `${baseUrl}${location.pathname}`,
      type: "website",
      image: "/ring-ruby-logo.webp",
      robots: "index, follow",
    };

    const pageMetadata = {
      "/": {
        title: "Caritas Inn Igbobi | Luxury Accommodation in Yaba, Lagos",
        description:
          "Caritas Inn Igbobi offers refined comfort just minutes from the University of Lagos - well-appointed rooms, attentive service, and easy access to Igbobi College Road and WAEC Bus-stop.",
      },
      "/about": {
        title: "About Us | Caritas Inn Igbobi",
        description:
          "Discover the story behind Caritas Inn Igbobi and our commitment to providing exceptional hospitality in Yaba, Lagos.",
      },
      "/contact": {
        title: "Contact Us | Caritas Inn Igbobi",
        description:
          "Get in touch with Caritas Inn Igbobi. Our friendly staff is ready to assist with your booking and inquiries.",
      },
      "/booking-confirmation": {
        title: "Booking Confirmation | Caritas Inn Igbobi",
        description:
          "Your booking confirmation at Caritas Inn Igbobi.",
        robots: "noindex, follow",
      },
      "/privacy-policy": {
        title: "Privacy Policy | Caritas Inn Igbobi",
        description:
          "Read Caritas Inn Igbobi's privacy policy to learn how we collect, use, and protect your personal information.",
      },
      "/terms-of-service": {
        title: "Terms and Conditions | Caritas Inn Igbobi",
        description:
          "Read the terms and conditions that apply to bookings and website use at Caritas Inn Igbobi.",
      },
      "/rewards": {
        title: "Rewards | Caritas Inn Igbobi",
        description:
          "Join our rewards programme free with your phone number and collect points on your stays at every Five Clover, Caritas Inn and Ring Ruby hotel.",
      },

    };

    return { ...defaultMetadata, ...(pageMetadata[location.pathname] || {}) };
  };

  const metadata = getPageMetadata();

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen flex flex-col">
      {/* SEO Component */}
      <SafeHelmet>
        <title>{metadata.title}</title>
        <meta name="description" content={metadata.description} />
        <meta property="og:title" content={metadata.title} />
        <meta property="og:description" content={metadata.description} />
        <meta property="og:url" content={metadata.url} />
        <meta property="og:type" content={metadata.type} />
        <meta property="og:image" content={metadata.image} />
        <meta name="robots" content={metadata.robots} />
        <link rel="canonical" href={metadata.url} />
      </SafeHelmet>
      <SchemaMarkup branchId={branchId} />
      <header>{!isHome && <MainNavBar />}</header>
      <main>
        {/* Route changes cross-fade. Opacity only: a transform here would
            re-anchor every position:fixed element on the page (menus,
            modals) to this wrapper instead of the viewport. */}
        <MotionDiv
          key={location.pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.45 }}
        >
          <Outlet context={contextValue} />
        </MotionDiv>
      </main>
    </div>
    </MotionConfig>
  );
}
