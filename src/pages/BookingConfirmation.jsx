import { useNavigate } from "react-router-dom";
import { useState, useEffect, useMemo } from "react";
import { useOutletContext } from "react-router-dom";
import Button from "../components/shared/Button";
import CustomInput from "../components/shared/CustomInput";
import PhoneInput from "../components/shared/PhoneInput";
import DatePicker from "../components/shared/DatePicker";
import Footer from "../components/shared/Footer";
import { createReservation, fetchBlockedDates } from "../utils/booking-api";
import { getTurnstileToken, preloadTurnstile } from "../utils/turnstile";
import { localTodayISO } from "../utils/date-utils";
import { toast } from "react-toastify";
import { suggestEmail } from "../utils/email-suggest";
import { clearStored, useStoredState } from "../utils/stored-state";
import { useRewardsStatus } from "../utils/rewards-api";
import { checkReferralCode, codeDiscountPerNight, fetchReferralSettings, normaliseCode, rememberedReferral } from "../utils/referral";

// Define the context type (optional, for TypeScript; can omit if not using TS)
const useSharedContext = () => {
  const context = useOutletContext();
  if (!context) {
    console.error("No context available in BookingConfirmationPage");
    throw new Error(
      "Component must be used within a layout providing shared context"
    );
  }
  return context;
};

export default function BookingConfirmationPage() {
  const navigate = useNavigate();

  // Access shared state from Outlet context
  const {
    checkInDate,
    setCheckInDate,
    checkOutDate,
    setCheckOutDate,
    numberOfRooms,
    setNumberOfRooms,
    roomType,
    setRoomType,
    roomTypeId,
    branchId,
    totalPayment,
    withBreakfast,
    setWithBreakfast,
    updateTotalPayment,
    roomTypes,
    isLoadingRooms,
    fetchAvailableRooms, // Function to refresh room availability
  } = useSharedContext();

  // Live room counts come from Root's one quiet refresh (2026-11-06): this
  // page's own refetches - four per announcement, each disabling the
  // dropdowns - made them blink and close while a guest was choosing.

  // Get the currently selected room details
  const selectedRoom = roomTypes?.find(
    (room) => room.room_type_name === roomType
  );
  // Breakfast is a choice only where the room type has a breakfast price
  // (owner, 2026-11-19); it starts ticked.
  const breakfastPrice = Number(selectedRoom?.breakfast_rate || 0);
  const breakfastOffered = breakfastPrice > 0;
  const handleBreakfastChange = (on) => {
    setWithBreakfast(on);
    updateTotalPayment(roomType, numberOfRooms, on);
  };

  // The invisible person check, loaded now so it's ready at Book.
  useEffect(() => {
    preloadTurnstile();
  }, []);

  // Blocked dates for the selected room type (fetched from backend)
  const [blockedDates, setBlockedDates] = useState([]);

  useEffect(() => {
    if (!roomTypeId) { setBlockedDates([]); return; }
    const from = localTodayISO();
    const toDate = new Date();
    toDate.setFullYear(toDate.getFullYear() + 1);
    const to = toDate.toISOString().split("T")[0];
    fetchBlockedDates(roomTypeId, from, to)
      .then((dates) => setBlockedDates(Array.isArray(dates) ? dates : []))
      .catch(() => setBlockedDates([]));
  }, [roomTypeId]);

  // For the check-out picker: cap at the first blocked date that falls after check-in,
  // since any range that crosses a blocked night is unselectable.
  const maxCheckOutDate = useMemo(() => {
    if (!checkInDate || blockedDates.length === 0) return null;
    const future = blockedDates.filter((d) => d > checkInDate).sort();
    return future.length > 0 ? future[0] : null;
  }, [checkInDate, blockedDates]);

  // Earliest valid check-out is the day after check-in
  const minCheckOutDate = useMemo(() => {
    if (!checkInDate) return localTodayISO();
    const d = new Date(checkInDate + "T00:00:00");
    d.setDate(d.getDate() + 1);
    return d.toISOString().split("T")[0];
  }, [checkInDate]);

  // True when dates + room type are all set but the room type is fully booked for that range
  const hasDateConflict =
    !isLoadingRooms &&
    !!roomType &&
    !!checkInDate &&
    !!checkOutDate &&
    selectedRoom?.total_rooms === 0;

  // Form state - kept across reloads until the booking goes through.
  const [formData, setFormData] = useStoredState("guest", {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
  });

  // "Send me offers and news" (owner, 2026-12-01): unticked until the guest
  // ticks it; the server records the answer either way.
  const [marketingOptIn, setMarketingOptIn] = useStoredState("offers", false);

  // "Join Five Clover Rewards" (owner, 2026-12-03; backend phase-112):
  // unticked, and shown only while Head Office has website sign-ups on.
  const rewards = useRewardsStatus();
  const rewardsOpen = Boolean(rewards?.open);
  const rewardsName = rewards?.programme_name || "Five Clover Rewards";
  const [joinRewards, setJoinRewards] = useStoredState("rewards", false);

  // The guest's special requests (owner, 2026-12-02): shown on the booking in
  // the PMS, where the desk can edit them.
  const [specialRequests, setSpecialRequests] = useStoredState("requests", "");

  // An affiliate's referral or promo code (owner, 2026-12-02; backend
  // phase-110): the box shows only while Head Office has Affiliates on, and
  // starts with the code of a ?ref= link this browser opened. The server
  // decides what it takes off; a code that isn't valid never stops a booking.
  const [referralOn, setReferralOn] = useState(false);
  const [rememberedCode] = useState(() => rememberedReferral());
  const [referralCode, setReferralCode] = useStoredState("referral", () => rememberedCode || "", (v) => Boolean(v));
  const [referralResult, setReferralResult] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchReferralSettings().then((s) => {
      if (cancelled || !s?.enabled) return;
      setReferralOn(true);
      if (rememberedCode) {
        checkReferralCode(rememberedCode)
          .then((r) => !cancelled && setReferralResult(r))
          .catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rememberedCode]);
  const checkReferral = async () => {
    if (!referralCode.trim()) {
      setReferralResult(null);
      return;
    }
    const code = normaliseCode(referralCode);
    if (!code) {
      setReferralResult({ valid: false, message: "This code isn't valid at this hotel." });
      return;
    }
    try {
      setReferralResult(await checkReferralCode(code));
    } catch {
      setReferralResult(null);
    }
  };

  // Modal state
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [reservationData, setReservationData] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Validation and error state
  const [validationError, setValidationError] = useState({
    show: false,
    message: "",
  });

  // Helper to set validation error
  const setFormError = (message = "") => {
    setValidationError({ show: true, message });
  };

  // Helper to clear validation error
  const clearFormError = () => {
    setValidationError({ show: false, message: "" });
  };

  // Handle form input changes
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
    // Clear validation error when user starts typing
    if (validationError.show) {
      clearFormError();
    }
  };

  // PhoneInput hands back the composed value rather than an event, but the
  // rest of the behaviour (clearing a showing validation error as the guest
  // types) has to stay identical to every other field on this form.
  const handlePhoneChange = (value) => {
    setFormData((prev) => ({ ...prev, phone: value }));
    if (validationError.show) {
      clearFormError();
    }
  };

  // Handle room type change
  const handleRoomTypeChange = (selectedRoomType) => {
    setRoomType(selectedRoomType);
    setNumberOfRooms("");
    // Reset dates so the guest picks fresh dates scoped to the new room type
    setCheckInDate("");
    setCheckOutDate("");
    clearFormError();
    updateTotalPayment(selectedRoomType, 1);
  };

  // Handle number of rooms change
  const handleNumberOfRoomsChange = (value) => {
    setNumberOfRooms(value);
    if (validationError.show) {
      clearFormError();
    }
    // Update total payment with the selected room and number of rooms
    updateTotalPayment(roomType, value);
  };

  const emailSuggestion = suggestEmail(formData.email);

  // Validation logic
  const isFormValid = () => {
    const requiredFields = [
      formData.firstName.trim(),
      formData.lastName.trim(),
      formData.email.trim(),
      formData.phone.trim(),
      roomType,
      numberOfRooms,
      checkInDate,
      checkOutDate,
    ];
    return requiredFields.every(
      (field) => field !== "" && field !== null && field !== undefined
    );
  };

  const getMissingFields = () => {
    const missingFields = [];
    if (!formData.firstName.trim()) missingFields.push("First Name");
    if (!formData.lastName.trim()) missingFields.push("Last Name");
    if (!formData.email.trim()) missingFields.push("Email Address");
    if (!formData.phone.trim()) missingFields.push("Phone Number");
    if (!roomType) missingFields.push("Room Type");
    if (!numberOfRooms) missingFields.push("Number of Rooms");
    if (!checkInDate) missingFields.push("Check-in Date");
    if (!checkOutDate) missingFields.push("Check-out Date");
    return missingFields;
  };

  // Format date to YYYY-MM-DD, handling both YYYY-MM-DD and MM/DD/YYYY formats
  const formatDate = (dateString) => {
    if (!dateString) return "";

    // If already in YYYY-MM-DD format, return as is
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
      return dateString;
    }

    // Handle MM/DD/YYYY format from date picker
    if (dateString.includes("/")) {
      const [month, day, year] = dateString.split("/").map(Number);
      const date = new Date(year, month - 1, day);

      // Ensure we have a valid date
      if (isNaN(date.getTime())) {
        console.error("Invalid date format:", dateString);
        return "";
      }

      // Format as YYYY-MM-DD
      return date.toISOString().split("T")[0];
    }

    console.error("Unsupported date format:", dateString);
    return "";
  };

  // What a valid code takes off the stay, for the summary (the server's own sum).
  const referralNights = (() => {
    const from = Date.parse(formatDate(checkInDate));
    const to = Date.parse(formatDate(checkOutDate));
    return from && to && to > from ? Math.round((to - from) / 86400000) : 0;
  })();
  const appliedCode = referralOn ? normaliseCode(referralCode) : null;
  const referralDiscount =
    appliedCode && referralResult?.valid && referralResult.code === appliedCode
      ? codeDiscountPerNight(referralResult, selectedRoom?.base_rate) * Number(numberOfRooms || 1) * referralNights
      : 0;

  // Handle booking confirmation
  const handleConfirmBooking = async () => {

    if (!isFormValid()) {
      setFormError("Please fill in all required fields");
      return;
    }

    // roomTypeId comes from the shared context (set from backend data in Root.jsx)
    if (!roomTypeId) {
      toast.error("Please select a valid room type");
      return;
    }

    try {
      setIsSubmitting(true);

      // Format dates
      const checkIn = formatDate(checkInDate);
      const checkOut = formatDate(checkOutDate);

      if (!checkIn || !checkOut) {
        throw new Error(
          "Invalid date format. Please check your dates and try again."
        );
      }

      const reservationPayload = {
        branch_id: branchId,
        room_type_id: roomTypeId, // Use the ID from backend/context
        guest_name: `${formData.firstName} ${formData.lastName}`.trim(),
        check_in: checkIn,
        check_out: checkOut,
        rooms_booked: parseInt(numberOfRooms, 10),
        email: formData.email,
        phone_number: formData.phone,
        // The server charges breakfast unless this says no.
        without_breakfast: breakfastOffered ? !withBreakfast : false,
        marketing_opt_in: marketingOptIn,
        ...(rewardsOpen && joinRewards ? { join_rewards: true } : {}),
        ...(specialRequests.trim() ? { special_requests: specialRequests.trim() } : {}),
        ...(appliedCode ? { affiliate_code: appliedCode, affiliate_source: appliedCode === rememberedCode ? "link" : "typed" } : {}),
      };

      // Proof a person is booking (Cloudflare Turnstile); null when the
      // check is off, and the server decides.
      const turnstileToken = await getTurnstileToken();
      const response = await createReservation(
        turnstileToken ? { ...reservationPayload, turnstile_token: turnstileToken } : reservationPayload
      );

      if (response.reservation_id) {
        setReservationData({
          id: response.reservation_id,
          guestName: reservationPayload.guest_name,
          checkIn: checkInDate,
          checkOut: checkOutDate,
          roomType,
          roomsBooked: numberOfRooms,
          // The server's price, a referral code's discount included.
          totalAmount: response.total_rate != null ? Number(response.total_rate) : totalPayment,
          breakfast: breakfastOffered ? (withBreakfast ? "Included" : "Not included") : null,
          joinedRewards: rewardsOpen && joinRewards,
          // For the Rewards page's form, so the guest doesn't type it all again.
          rewardsPrefill: {
            firstName: formData.firstName.trim(),
            lastName: formData.lastName.trim(),
            email: formData.email.trim(),
            phone: formData.phone,
          },
        });
        setShowSuccessModal(true);
        // Done: the next person at this computer starts with an empty form.
        clearStored("guest", "offers", "referral", "requests", "rewards");
        setSpecialRequests("");
        setReferralCode("");
        setMarketingOptIn(false);
        setJoinRewards(false);
        await fetchAvailableRooms(checkInDate, checkOutDate);
      }
    } catch (error) {
      // Status and message only - the request carried the guest's name,
      // email and phone, which don't belong in a browser console.
      console.error("Booking request failed:", error.response?.status, error.response?.data?.message || error.message);

      if (
        error.response?.status === 409 &&
        (error.response?.data?.message?.includes("Insufficient availability") ||
          error.response?.data?.error?.includes("Insufficient availability"))
      ) {
        setFormError(
          "There are no more rooms for the selected category. Please click the refresh button to see available rooms."
        );
      } else {
        const errorMessage =
          error.response?.data?.message ||
          error.response?.data?.error ||
          error.message ||
          "Failed to create reservation. Please check your details and try again.";
        toast.error(errorMessage);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Close modal, reset form, and redirect to contact page
  const handleCloseModal = () => {
    setShowSuccessModal(false);
    // Reset form
    setFormData({
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
    });
    // Redirect to contact page, opened at its top (owner, 2026-12-04: it
    // opened on the footer, where this page had been scrolled to).
    window.scrollTo(0, 0);
    navigate("/contact");
    requestAnimationFrame(() => window.scrollTo(0, 0));
  };

  return (
    <>
      <div className="min-h-[100vh] flex flex-col justify-between">
        <div>
          <div className="py-[12rem] px-[6rem] max-lg:px-[12rem] max-sm:px-[2rem] w-full">
            <div className="flex max-sm:flex-col max-sm:gap-[2.4rem] justify-between items-center max-sm:items-start mb-[4.8rem]">
              <h1 className="text-6xl font-secondary font-bold text-[color:var(--text-color)]">
                Booking Confirmation
              </h1>
            </div>
            <div className="flex max-lg:flex-col gap-[4.8rem] w-full">
              <div
                data-component="Booking Confirmation"
                className="w-[50%] max-lg:w-[100%]"
              >
                {/* Personal Information Form */}
                <div className="flex flex-col w-[full] gap-[2.4rem]">
                  <h2 className="text-4xl font-secondary font-bold text-[color:var(--text-color)]">
                    Personal Information
                  </h2>

                  <div className="flex max-sm:flex-col w-full gap-[2.4rem]">
                    <CustomInput
                      variant="default"
                      type="text"
                      id="firstName"
                      label="First Name"
                      name="firstName"
                      value={formData.firstName}
                      onChange={handleInputChange}
                    >
                      Enter your first name
                    </CustomInput>

                    <CustomInput
                      variant="default"
                      type="text"
                      id="lastName"
                      label="Last Name"
                      name="lastName"
                      value={formData.lastName}
                      onChange={handleInputChange}
                    >
                      Enter your last name
                    </CustomInput>
                  </div>

                  <div className="flex flex-row max-sm:flex-col gap-[2.4rem]">
                    <div className="flex w-full flex-col gap-[0.6rem]">
                      <CustomInput
                        variant="default"
                        type="email"
                        id="email"
                        label="Email Address"
                        name="email"
                        value={formData.email}
                        onChange={handleInputChange}
                      >
                        Enter your email address
                      </CustomInput>
                      {/* A mistyped domain ("gmial.com") is the commonest way
                          a real guest's confirmation goes nowhere (2026-09-28). */}
                      {emailSuggestion && (
                        <button
                          type="button"
                          onClick={() => setFormData((current) => ({ ...current, email: emailSuggestion }))}
                          className="self-start text-left text-lg cursor-pointer"
                        >
                          Did you mean <span className="font-bold underline">{emailSuggestion}</span>?
                        </button>
                      )}
                    </div>

                    {/* Not a CustomInput: the country code has to be picked,
                        not typed. Styled to match one so the row still reads
                        as a single form. */}
                    <div className="flex w-full flex-col gap-[1rem]">
                      <label htmlFor="phone" className="block text-xl font-bold">
                        Phone Number
                      </label>
                      <PhoneInput
                        id="phone"
                        value={formData.phone}
                        onChange={handlePhoneChange}
                        placeholder="Enter your phone number"
                        selectClassName="text-lg focus:outline-none focus:ring-0 border-b border-b-[color:var(--text-color)]/50 bg-transparent"
                        inputClassName="text-lg focus:outline-none focus:ring-0 border-b border-b-[color:var(--text-color)]/50"
                      />
                    </div>
                  </div>

                  {referralOn && (
                    <div className="flex w-full flex-col gap-[1rem]">
                      <label htmlFor="referral-code" className="block text-xl font-bold">
                        Referral or promo code (optional)
                      </label>
                      <input
                        id="referral-code"
                        value={referralCode}
                        maxLength={20}
                        autoComplete="off"
                        placeholder="e.g. TOMI10"
                        onChange={(e) => {
                          setReferralCode(e.target.value.toUpperCase());
                          setReferralResult(null);
                        }}
                        onBlur={checkReferral}
                        className="text-lg uppercase focus:outline-none focus:ring-0 border-b border-b-[color:var(--text-color)]/50 bg-transparent py-1"
                      />
                      {referralResult && (
                        <p className={`text-lg ${referralResult.valid ? "text-green-700" : "text-red-600"}`} role="status">
                          {referralResult.message}
                          {referralResult.valid && referralDiscount > 0
                            ? ` Your total: ₦${(Number(totalPayment || 0) - referralDiscount).toLocaleString()}.`
                            : ""}
                          {referralResult.valid ? "" : " You can still book without it."}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-row max-sm:flex-col gap-[2.4rem]">
                    <div className="flex flex-col w-[50%] max-sm:w-full min-w-[16rem] gap-[.8rem]">
                      <label
                        htmlFor="room-type"
                        className="text-lg font-semibold text-[color:var(--text-color)]"
                      >
                        Room Type
                      </label>
                      {isLoadingRooms && roomTypes.length === 0 ? (
                        <div className="py-2 text-gray-500">
                          Loading room types...
                        </div>
                      ) : (
                        <select
                          id="room-type"
                          value={roomType || ""}
                          onChange={(e) => handleRoomTypeChange(e.target.value)}
                          className="cursor-pointer bg-transparent border-b-[.5px] border-[color:var(--text-color)]/50 py-2 focus:outline-none focus:border-[color:var(--emphasis)] hover:border-[color:var(--emphasis)] focus:bg-[color:var(--emphasis)]/10 text-xl"
                          disabled={isLoadingRooms}
                        >
                          <option value="">Select Room Type</option>
                          {roomTypes.map((room) => (
                            <option
                              key={room.room_type_id}
                              value={room.room_type_name}
                              disabled={room.total_rooms === 0}
                            >
                              {room.room_type_name} (₦
                              {Number(room.base_rate || 0).toLocaleString()}/night
                              {Number(room.breakfast_rate || 0) > 0
                                ? ` + ₦${Number(room.breakfast_rate).toLocaleString()} breakfast`
                                : ""})
                              {room.total_rooms === 0
                                ? " - Sold Out"
                                : ` - ${room.total_rooms} available`}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="flex flex-col w-[50%] max-sm:w-full gap-[.8rem]">
                      <label
                        htmlFor="number-of-rooms"
                        className="text-lg font-semibold text-[color:var(--text-color)]"
                      >
                        Number of Rooms
                      </label>
                      {isLoadingRooms && roomTypes.length === 0 ? (
                        <div className="py-2 text-gray-500">
                          Loading room availability...
                        </div>
                      ) : !roomType ? (
                        <div className="text-gray-500">
                          Select room type first
                        </div>
                      ) : (
                        <select
                          id="number-of-rooms"
                          value={numberOfRooms || ""}
                          onChange={(e) =>
                            handleNumberOfRoomsChange(e.target.value)
                          }
                          className="cursor-pointer bg-transparent border-b-[.5px] border-[color:var(--text-color)]/50 py-2 focus:outline-none focus:border-[color:var(--emphasis)] hover:border-[color:var(--emphasis)] focus:bg-[color:var(--emphasis)]/10 text-xl"
                          disabled={
                            !roomType ||
                            isLoadingRooms ||
                            !selectedRoom ||
                            (selectedRoom && selectedRoom.total_rooms === 0)
                          }
                        >
                          <option value="">Select Number of Rooms</option>
                          {selectedRoom?.total_rooms > 0
                            ? Array.from(
                                {
                                  length: Math.min(
                                    selectedRoom.total_rooms,
                                    10
                                  ),
                                },
                                (_, i) => {
                                  const num = i + 1;
                                  const isMax =
                                    num ===
                                    Math.min(selectedRoom.total_rooms, 10);
                                  return (
                                    <option key={num} value={num}>
                                      {num} {num === 1 ? "Room" : "Rooms"}
                                      {isMax ? " (Max)" : ""}
                                    </option>
                                  );
                                }
                              )
                            : null}
                        </select>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-row max-sm:flex-col gap-[2.4rem]">
                    <DatePicker
                      label="Check in"
                      value={checkInDate}
                      onChange={(date) => {
                        setCheckInDate(date);
                        if (validationError.show) clearFormError();
                      }}
                      minDate={localTodayISO()}
                      blockedDates={blockedDates}
                      placeholder="Select check-in"
                    />
                    <DatePicker
                      label="Check out"
                      value={checkOutDate}
                      onChange={(date) => {
                        setCheckOutDate(date);
                        if (validationError.show) clearFormError();
                      }}
                      minDate={minCheckOutDate}
                      maxDate={maxCheckOutDate}
                      blockedDates={blockedDates}
                      placeholder="Select check-out"
                    />
                  </div>

                  {breakfastOffered && (
                    <label
                      htmlFor="with-breakfast"
                      className="flex items-center gap-3 text-xl cursor-pointer select-none text-[color:var(--text-color)]"
                    >
                      <input
                        id="with-breakfast"
                        type="checkbox"
                        checked={withBreakfast}
                        onChange={(e) => handleBreakfastChange(e.target.checked)}
                        className="w-6 h-6 shrink-0 cursor-pointer accent-[color:var(--emphasis)]"
                      />
                      Add breakfast: ₦{breakfastPrice.toLocaleString()} per room, per night
                    </label>
                  )}

                  {hasDateConflict && (
                    <div className="p-[1.6rem] bg-orange-50 border border-orange-200 rounded-lg">
                      <p className="text-lg text-orange-800">
                        Some dates in your selected range are already booked for this room type. Please choose different dates, or come back to create a new booking when future dates become available.
                      </p>
                    </div>
                  )}

                  <div className="flex w-full flex-col gap-[1rem]">
                    <label htmlFor="special-requests" className="block text-xl font-bold">
                      Special requests (optional)
                    </label>
                    <textarea
                      id="special-requests"
                      value={specialRequests}
                      maxLength={1000}
                      rows={3}
                      placeholder="e.g. Late arrival, a quiet room, an extra pillow"
                      onChange={(e) => setSpecialRequests(e.target.value)}
                      className="w-full text-lg rounded-lg border border-[color:var(--text-color)]/40 bg-transparent px-[1.4rem] py-[1rem] resize-y focus:outline-none focus:border-[color:var(--emphasis)] focus:ring-1 focus:ring-[color:var(--emphasis)]"
                    />
                  </div>

                  <label
                    htmlFor="marketing-opt-in"
                    className="flex items-start gap-3 text-xl cursor-pointer select-none text-[color:var(--text-color)]"
                  >
                    <input
                      id="marketing-opt-in"
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="w-6 h-6 mt-0.5 shrink-0 cursor-pointer accent-[color:var(--emphasis)]"
                    />
                    <span>
                      Send me offers and news by email.
                      <span className="block text-lg text-[color:var(--text-color)]/70">You can unsubscribe at any time.</span>
                    </span>
                  </label>

                  {rewardsOpen && (
                    <label
                      htmlFor="join-rewards"
                      className="flex items-start gap-3 text-xl cursor-pointer select-none text-[color:var(--text-color)]"
                    >
                      <input
                        id="join-rewards"
                        type="checkbox"
                        checked={joinRewards}
                        onChange={(e) => setJoinRewards(e.target.checked)}
                        className="w-6 h-6 mt-0.5 shrink-0 cursor-pointer accent-[color:var(--emphasis)]"
                      />
                      <span>
                        Join {rewardsName} with this phone number.
                        <span className="block text-lg text-[color:var(--text-color)]/70">
                          Free. Collect points on this stay and later ones.{" "}
                          <a href="/rewards#rewards-terms" target="_blank" rel="noopener noreferrer" className="underline">
                            Rewards terms
                          </a>
                        </span>
                      </span>
                    </label>
                  )}
                </div>
              </div>
              <div
                data-component="Booking Summary"
                className="w-[50%] max-lg:w-[100%]"
              >
                {/* Booking Summary */}
                <div className="bg-white p-[3rem] shadow-lg">
                  <h2 className="text-4xl font-secondary font-bold text-[color:var(--emphasis)] mb-[2rem]">
                    Booking Summary
                  </h2>

                  <div className="space-y-[1.5rem]">
                    <div className="flex justify-between items-center py-2 border-b border-[color:var(--light-gray)]/50">
                      <span className="text-lg font-semibold text-[color:var(--text-color)]">
                        Room Type:
                      </span>
                      <span className="text-lg text-[color:var(--emphasis)]">
                        {roomType || "Please select a room type"}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-2 border-b border-[color:var(--light-gray)]/50">
                      <span className="text-lg font-semibold text-[color:var(--text-color)]">
                        Number of Rooms:
                      </span>
                      <span className="text-lg text-[color:var(--emphasis)]">
                        {numberOfRooms
                          ? `${numberOfRooms} room${
                              numberOfRooms > 1 ? "s" : ""
                            }`
                          : "Please select number of rooms"}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-2 border-b border-[color:var(--light-gray)]/50">
                      <span className="text-lg font-semibold text-[color:var(--text-color)]">
                        Check-in Date:
                      </span>
                      <span className="text-lg text-[color:var(--emphasis)]">
                        {checkInDate || "Please select check-in date"}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-2 border-b border-[color:var(--light-gray)]/50">
                      <span className="text-lg font-semibold text-[color:var(--text-color)]">
                        Check-out Date:
                      </span>
                      <span className="text-lg text-[color:var(--emphasis)]">
                        {checkOutDate || "Please select check-out date"}
                      </span>
                    </div>

                    {breakfastOffered && (
                      <div className="flex justify-between items-center py-2 border-b border-[color:var(--light-gray)]/50">
                        <span className="text-lg font-semibold text-[color:var(--text-color)]">
                          Breakfast:
                        </span>
                        <span className="text-lg text-[color:var(--emphasis)]">
                          {withBreakfast ? "Included" : "Not included"}
                        </span>
                      </div>
                    )}

                    {referralDiscount > 0 && (
                      <div className="flex justify-between items-center py-2 border-b border-[color:var(--light-gray)]/50">
                        <span className="text-lg font-semibold text-[color:var(--text-color)]">
                          Code {appliedCode}:
                        </span>
                        <span className="text-lg text-green-700">
                          -₦{referralDiscount.toLocaleString()}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between items-center py-2 border-b-2 border-[color:var(--emphasis)]/50 pt-4">
                      <span className="text-xl font-bold text-[color:var(--text-color)]">
                        Total Payment:
                      </span>
                      <span className="text-2xl font-bold text-[color:var(--emphasis)]">
                        ₦{(Number(totalPayment || 0) - referralDiscount).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <Button
                    variant={isFormValid() && !hasDateConflict ? "emphasis" : "disabled"}
                    className={`mt-[3rem] text-xl py-3 ${
                      !isFormValid() || hasDateConflict ? "cursor-pointer hover:bg-gray-300" : ""
                    }`}
                    onClick={handleConfirmBooking}
                    disabled={isSubmitting || hasDateConflict}
                  >
                    {isSubmitting ? (
                      <div className="flex items-center gap-2">
                        <svg
                          className="animate-spin h-5 w-5"
                          viewBox="0 0 24 24"
                        >
                          <circle
                            className="opacity-25"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="4"
                            fill="none"
                          />
                          <path
                            className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                          />
                        </svg>
                        Processing...
                      </div>
                    ) : (
                      "Confirm Booking"
                    )}
                  </Button>
                </div>
              </div>

              {/* Validation Error Message */}
            </div>
            {validationError.show && (
              <div className="mt-[2rem] p-[2rem] bg-red-50 border border-red-200 rounded-lg">
                <h3 className="text-lg font-semibold text-red-800 mb-[1rem]">
                  {validationError.message ||
                    "Please fill in all required fields:"}
                </h3>
                <ul className="text-red-700">
                  {getMissingFields().map((field, index) => (
                    <li key={index} className="mb-[0.5rem]">
                      • {field}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
        {/* Success Modal */}
        {showSuccessModal && reservationData && (
          <div className="fixed inset-0 bg-black/80 shadow-xl bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
              <h2 className="text-3xl font-bold text-[color:var(--emphasis)] mb-4">
                Booking Confirmed! 🎉
              </h2>

              <div className="space-y-4 mb-6">
                <p className="text-xl">
                  Thank you,{" "}
                  <span className="font-semibold">
                    {reservationData.guestName}
                  </span>
                  ! Your booking has been placed on hold successfully.
                </p>

                <div className="bg-gray-50 p-4 rounded-lg">
                  <h3 className="font-bold text-2xl mb-2">
                    Reservation Details:
                  </h3>
                  <div className="grid grid-cols-2 gap-2 text-xl">
                    <div>Reservation ID:</div>
                    <div className="font-mono font-bold">
                      {reservationData.id}
                    </div>

                    <div>Room Type:</div>
                    <div>{reservationData.roomType}</div>

                    <div>Check-in:</div>
                    <div>
                      {new Date(reservationData.checkIn).toLocaleDateString(undefined, { timeZone: "Africa/Lagos" })}
                    </div>

                    <div>Check-out:</div>
                    <div>
                      {new Date(reservationData.checkOut).toLocaleDateString(undefined, { timeZone: "Africa/Lagos" })}
                    </div>

                    <div>Rooms:</div>
                    <div>{reservationData.roomsBooked}</div>

                    {reservationData.breakfast && (
                      <>
                        <div>Breakfast:</div>
                        <div>{reservationData.breakfast}</div>
                      </>
                    )}

                    <div>Total Amount:</div>
                    <div>₦{reservationData.totalAmount?.toLocaleString()}</div>
                  </div>
                </div>

                <div className="bg-[color:var(--accent)]/30 border-l-4 border-[color:var(--emphasis)] p-4">
                  <div className="flex">
                    <div className="flex-shrink-0">
                      <svg
                        className="h-10 w-10 text-yellow-400"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </div>
                    <div className="ml-3">
                      <p className="text-xl text-[]">
                        <strong>Important:</strong> This room has been booked on
                        hold for 2 hours. Please proceed to the hotel or contact
                        us to finalize your reservation and make payment.
                        <br />
                        <br />
                        <span className="font-bold">
                          Please save your Reservation ID:{" "}
                          <span className="text-lg">{reservationData.id}</span>
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                {reservationData.joinedRewards ? (
                  <p className="text-xl">
                    You've joined {rewardsName}. Give this phone number at the desk when you arrive.
                  </p>
                ) : (
                  rewardsOpen && (
                    <div className="border border-[color:var(--emphasis)]/40 rounded-lg p-4">
                      <p className="text-xl mb-3">
                        Collect points on this stay: join {rewardsName} free with this phone number.
                      </p>
                      <Button
                        variant="emphasis"
                        className="text-xl"
                        onClick={() => navigate("/rewards", { state: { rewardsPrefill: reservationData.rewardsPrefill } })}
                      >
                        Join {rewardsName}
                      </Button>
                    </div>
                  )
                )}
              </div>

              <div className="flex justify-end space-x-4">
                <Button
                  onClick={handleCloseModal}
                  variant="light-gray"
                  className="text-xl"
                >
                  Close
                </Button>
                <Button
                  onClick={() => {
                    // You could implement print functionality here
                    window.print();
                  }}
                  variant="emphasis"
                  className="text-xl"
                >
                  Print Confirmation
                </Button>
              </div>
            </div>
          </div>
        )}
        <Footer />
      </div>
    </>
  );
}
