const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, "data");
const BOOKINGS_FILE = path.join(DATA_DIR, "bookings.json");
const INQUIRIES_FILE = path.join(DATA_DIR, "inquiries.json");
const INBOX_FILE = path.join(DATA_DIR, "whatsapp-inbox.json");

const HOST_WHATSAPP = (process.env.HOST_WHATSAPP || "919999999999").replace(/\D/g, "");
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const DEMO_PAYMENT = !(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
const ADMIN_KEY = process.env.ADMIN_KEY || "lumai-admin-demo";
const WA_TOKEN = process.env.WHATSAPP_TOKEN || "";
const WA_PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
const WA_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || "lumai-demo-verify";

fs.mkdirSync(DATA_DIR, { recursive: true });
for (const file of [BOOKINGS_FILE, INQUIRIES_FILE, INBOX_FILE]) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, "[]\n");
}

app.use(express.json({ limit: "100kb" }));
// Static site lives in /docs — served locally here and published via GitHub Pages.
app.use(express.static(path.join(__dirname, "docs")));

/* ------------------------------- helpers ------------------------------- */

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8") || "[]");
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const clean = (value, max = 240) => String(value || "").trim().replace(/\s+/g, " ").slice(0, max);
const digits = (value) => String(value || "").replace(/\D/g, "");
const normalizePhone = (value) => {
  let phone = digits(value);
  if (phone.length === 10) phone = "91" + phone;
  if (phone.startsWith("0")) phone = "91" + phone.slice(1);
  return phone;
};
const validPhone = (value) => /^91[6-9]\d{9}$/.test(normalizePhone(value));
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const money = (value) => Math.round(Number(value) || 0);

function isoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function addDaysISO(days) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}
function parseDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}
function nightsBetween(checkIn, checkOut) {
  const start = parseDateOnly(checkIn);
  const end = parseDateOnly(checkOut);
  if (!start || !end) return 0;
  return Math.round((end - start) / 86400000);
}
function todayISO() {
  return isoDate(new Date());
}
function overlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}
function randomId(prefix) {
  return prefix + crypto.randomBytes(4).toString("hex").toUpperCase();
}
function bookingRef() {
  const date = new Date();
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  return `NV-${stamp}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}
function waLink(phone, message) {
  return `https://wa.me/${digits(phone)}?text=${encodeURIComponent(message)}`;
}

/* ------------------------------- content ------------------------------- */

const properties = [
  {
    id: "casa-sol",
    name: "Casa Sol",
    location: "Assagao, Goa",
    region: "Goa",
    type: "3 BHK",
    bedrooms: 3,
    bathrooms: 3,
    maxGuests: 6,
    basePrice: 12500,
    cleaningFee: 1200,
    rating: 4.96,
    reviews: 38,
    badge: "Guest favourite",
    image: "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1600&q=80",
    description: "A sun-washed Portuguese villa with a private pool, shaded veranda and slow, barefoot mornings in Assagao.",
    amenities: ["Private pool", "Breakfast included", "Wi-Fi", "Air conditioning", "Caretaker"]
  },
  {
    id: "mango-house",
    name: "The Mango House",
    location: "Alibaug, Maharashtra",
    region: "Alibaug",
    type: "Villa",
    bedrooms: 4,
    bathrooms: 4,
    maxGuests: 10,
    basePrice: 18900,
    cleaningFee: 1800,
    rating: 4.91,
    reviews: 26,
    badge: "Great for groups",
    image: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1600&q=80",
    description: "An old family home reimagined for long lunches, pool afternoons and weekends that run on no clock at all.",
    amenities: ["Private pool", "Chef on call", "Wi-Fi", "Garden", "Pet friendly"],
    blackouts: [{ from: addDaysISO(14), to: addDaysISO(17), reason: "Host calendar block" }]
  },
  {
    id: "mist-and-pine",
    name: "Mist & Pine",
    location: "Lonavala, Maharashtra",
    region: "Lonavala",
    type: "2 BHK",
    bedrooms: 2,
    bathrooms: 2,
    maxGuests: 4,
    basePrice: 7400,
    cleaningFee: 800,
    rating: 4.88,
    reviews: 44,
    badge: "Mountain view",
    image: "https://images.unsplash.com/photo-1518780664697-55e3ad937233?auto=format&fit=crop&w=1600&q=80",
    description: "A quiet two-bedroom cottage wrapped in monsoonal green, with a fireplace, a reading nook and valley views.",
    amenities: ["Valley view", "Fireplace", "Wi-Fi", "Breakfast hamper", "Bonfire"]
  },
  {
    id: "lakeview-haveli",
    name: "Lakeview Haveli",
    location: "Udaipur, Rajasthan",
    region: "Udaipur",
    type: "3 BHK",
    bedrooms: 3,
    bathrooms: 3,
    maxGuests: 6,
    basePrice: 15200,
    cleaningFee: 1400,
    rating: 4.94,
    reviews: 31,
    badge: "Heritage hideaway",
    image: "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1600&q=80",
    description: "Arched doorways, hand-painted ceilings and a rooftop made for sundowners above the old city.",
    amenities: ["Rooftop terrace", "Lake view", "Wi-Fi", "Breakfast included", "Concierge"]
  },
  {
    id: "coffee-estate",
    name: "The Coffee Estate",
    location: "Madikeri, Coorg",
    region: "Coorg",
    type: "2 BHK",
    bedrooms: 2,
    bathrooms: 2,
    maxGuests: 4,
    basePrice: 8600,
    cleaningFee: 900,
    rating: 4.89,
    reviews: 19,
    badge: "Off-grid escape",
    image: "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1600&q=80",
    description: "Wake up to birdsong in a plantation cottage surrounded by coffee, cardamom and rolling hills.",
    amenities: ["Plantation walk", "Home-cooked meals", "Wi-Fi", "Fireplace", "Nature guide"],
    blackouts: [{ from: addDaysISO(21), to: addDaysISO(23), reason: "Owner stay" }]
  },
  {
    id: "villa-azul",
    name: "Villa Azul",
    location: "Vagator, Goa",
    region: "Goa",
    type: "Villa",
    bedrooms: 4,
    bathrooms: 4,
    maxGuests: 8,
    basePrice: 16800,
    cleaningFee: 1600,
    rating: 4.93,
    reviews: 22,
    badge: "Sea breeze",
    image: "https://images.unsplash.com/photo-1600047509807-ba8f99d2cdde?auto=format&fit=crop&w=1600&q=80",
    description: "A whitewashed four-bedroom escape minutes from the beach, with a long pool and an even longer lunch table.",
    amenities: ["Private pool", "5 min to beach", "Wi-Fi", "Chef on call", "Airport pickup"]
  }
];

/* ------------------------------- pricing ------------------------------- */

function calculateQuote(property, checkIn, checkOut, guests, addons = {}) {
  const nights = nightsBetween(checkIn, checkOut);
  if (!nights || nights < 1) throw new Error("Choose a valid check-in and check-out date.");
  if (nights > 30) throw new Error("For stays longer than 30 nights, please contact the concierge.");
  if (!Number.isInteger(Number(guests)) || Number(guests) < 1) throw new Error("Select at least one guest.");
  if (Number(guests) > property.maxGuests) throw new Error(`${property.name} hosts up to ${property.maxGuests} guests.`);

  let roomTotal = 0;
  let weekendTotal = 0;
  const start = parseDateOnly(checkIn);
  for (let i = 0; i < nights; i++) {
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + i);
    const isWeekend = day.getUTCDay() === 5 || day.getUTCDay() === 6;
    roomTotal += property.basePrice;
    if (isWeekend) weekendTotal += Math.round(property.basePrice * 0.15);
  }

  const addonLines = [];
  if (addons.airportPickup) addonLines.push({ label: "Airport pickup", amount: 1500 });
  if (addons.breakfast) addonLines.push({ label: `Daily breakfast · ${guests} guests`, amount: 450 * Number(guests) * nights });
  if (addons.earlyCheckin) addonLines.push({ label: "Early check-in", amount: 750 });
  const addonsTotal = addonLines.reduce((sum, item) => sum + item.amount, 0);
  const serviceFee = money((roomTotal + weekendTotal + addonsTotal) * 0.05);
  const taxes = money((roomTotal + weekendTotal + addonsTotal + property.cleaningFee + serviceFee) * 0.12);
  const total = roomTotal + weekendTotal + property.cleaningFee + addonsTotal + serviceFee + taxes;

  return {
    nights,
    nightlyRate: property.basePrice,
    weekendTotal,
    roomTotal,
    cleaningFee: property.cleaningFee,
    addonLines,
    addonsTotal,
    serviceFee,
    taxes,
    total: money(total),
    currency: "INR"
  };
}

function checkAvailability(property, checkIn, checkOut, guests) {
  const today = todayISO();
  if (!parseDateOnly(checkIn) || !parseDateOnly(checkOut)) return { available: false, reason: "Choose valid stay dates." };
  if (checkIn < today) return { available: false, reason: "Check-in cannot be in the past." };
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) return { available: false, reason: "Check-out must be after check-in." };
  if (nights > 30) return { available: false, reason: "Maximum stay is 30 nights. Ask our concierge for longer stays." };
  if (Number(guests) > property.maxGuests) return { available: false, reason: `This home hosts up to ${property.maxGuests} guests.` };
  if (Number(guests) < 1) return { available: false, reason: "Select at least one guest." };

  const blocks = [...(property.blackouts || [])];
  const bookings = read(BOOKINGS_FILE).filter((booking) => booking.propertyId === property.id && booking.status === "confirmed");
  for (const booking of bookings) blocks.push({ from: booking.checkIn, to: booking.checkOut, reason: "Already booked" });
  const clash = blocks.find((block) => overlap(checkIn, checkOut, block.from, block.to));
  if (clash) return { available: false, reason: "Those dates are already taken. Try a different window." };

  try {
    return { available: true, reason: "Available for your dates", quote: calculateQuote(property, checkIn, checkOut, guests, {}) };
  } catch (error) {
    return { available: false, reason: error.message };
  }
}

function publicProperty(property) {
  return { ...property, blackouts: undefined };
}

/* ------------------------------- whatsapp ------------------------------- */

async function sendWhatsApp(to, message) {
  const phone = normalizePhone(to);
  if (!phone) return { status: "skipped", reason: "No phone number" };
  if (!WA_TOKEN || !WA_PHONE_ID) return { status: "simulated", to: phone, preview: message };
  try {
    const response = await fetch(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body: message } })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return { status: "failed", to: phone, error: data?.error?.message || "WhatsApp API error" };
    return { status: "sent", to: phone, messageId: data?.messages?.[0]?.id || null };
  } catch (error) {
    return { status: "failed", to: phone, error: error.message };
  }
}

function guestMessage(booking) {
  return `Hi ${booking.guest.name}, your Lumai Ghar booking is confirmed.\n\nBooking: ${booking.id}\nHome: ${booking.propertyName}, ${booking.propertyLocation}\nCheck-in: ${booking.checkIn} (2:00 PM)\nCheck-out: ${booking.checkOut} (11:00 AM)\nGuests: ${booking.guests}\nTotal paid: ₹${booking.quote.total.toLocaleString("en-IN")}\n\nWe will share arrival details closer to your stay. Reply here for anything at all.`;
}
function hostMessage(booking) {
  return `New confirmed booking · ${booking.id}\n\n${booking.guest.name} (${booking.guest.phone})\n${booking.propertyName}, ${booking.propertyLocation}\n${booking.checkIn} → ${booking.checkOut}\n${booking.guests} guests\n₹${booking.quote.total.toLocaleString("en-IN")} paid\n${booking.guest.notes ? "Note: " + booking.guest.notes : "No special requests"}`;
}

async function notifyBooking(booking) {
  const guestText = guestMessage(booking);
  const adminText = hostMessage(booking);
  const [guest, admin] = await Promise.all([
    sendWhatsApp(booking.guest.phone, guestText),
    sendWhatsApp(HOST_WHATSAPP, adminText)
  ]);
  return {
    guest: { ...guest, waLink: waLink(booking.guest.phone, guestText) },
    admin: { ...admin, waLink: waLink(HOST_WHATSAPP, adminText) }
  };
}

/* -------------------------------- routes -------------------------------- */

app.get("/api/config", (req, res) => {
  res.json({
    brand: "Lumai Ghar",
    demoPayment: DEMO_PAYMENT,
    razorpayKeyId: DEMO_PAYMENT ? null : RAZORPAY_KEY_ID,
    hostWhatsApp: HOST_WHATSAPP,
    minDate: todayISO()
  });
});

app.get("/api/properties", (req, res) => {
  const { checkIn, checkOut, guests = 2, type = "All" } = req.query;
  const guestCount = Number(guests) || 2;
  let list = properties;
  if (type && type !== "All") {
    list = type === "Villas" ? list.filter((property) => property.type === "Villa") : list.filter((property) => property.type === type);
  }
  res.json({
    properties: list.map((property) => {
      const result = checkIn && checkOut ? checkAvailability(property, checkIn, checkOut, guestCount) : null;
      return {
        ...publicProperty(property),
        availability: result ? { available: result.available, reason: result.reason } : null,
        sampleQuote: (() => {
          try {
            const end = checkOut || addDaysISO(3);
            const start = checkIn || addDaysISO(0);
            return calculateQuote(property, start, end, Math.min(guestCount, property.maxGuests), {});
          } catch {
            return null;
          }
        })()
      };
    })
  });
});

app.get("/api/availability", (req, res) => {
  const property = properties.find((item) => item.id === req.query.propertyId);
  if (!property) return res.status(404).json({ error: "Home not found." });
  const { checkIn, checkOut, guests = 1, addons = "" } = req.query;
  const result = checkAvailability(property, checkIn, checkOut, guests);
  if (!result.available) return res.json({ ...result, property: publicProperty(property) });

  const addonFlags = String(addons).split(",").filter(Boolean).reduce((flags, key) => ({ ...flags, [key]: true }), {});
  let quote;
  try {
    quote = calculateQuote(property, checkIn, checkOut, guests, addonFlags);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  res.json({ available: true, reason: "Available for your dates", quote, property: publicProperty(property) });
});

app.post("/api/inquiries", async (req, res) => {
  const name = clean(req.body.name, 80);
  const phone = normalizePhone(req.body.phone);
  const email = clean(req.body.email, 120);
  const message = clean(req.body.message, 600);
  const dates = clean(req.body.dates, 80);
  if (name.length < 2) return res.status(400).json({ error: "Please share your name." });
  if (!validPhone(phone)) return res.status(400).json({ error: "Please enter a valid 10-digit Indian mobile number." });
  if (message.length < 5) return res.status(400).json({ error: "Tell us a little more about your plans." });
  if (email && !validEmail(email)) return res.status(400).json({ error: "Please enter a valid email address." });

  const inquiry = {
    id: randomId("INQ-"),
    createdAt: new Date().toISOString(),
    name,
    phone,
    email: email || null,
    dates: dates || null,
    message,
    status: "new"
  };
  const inquiries = read(INQUIRIES_FILE);
  inquiries.unshift(inquiry);
  write(INQUIRIES_FILE, inquiries);

  const text = `New stay inquiry\n\n${name} · ${phone}\n${dates ? "Dates: " + dates + "\n" : ""}${email ? "Email: " + email + "\n" : ""}\n${message}`;
  const whatsapp = await sendWhatsApp(HOST_WHATSAPP, text);
  res.status(201).json({ inquiry, whatsapp: { ...whatsapp, waLink: waLink(HOST_WHATSAPP, text) } });
});

app.post("/api/payments/create-order", async (req, res, next) => {
  try {
    const { propertyId, checkIn, checkOut, guests, addons = {}, guest = {} } = req.body;
    const property = properties.find((item) => item.id === propertyId);
    if (!property) return res.status(404).json({ error: "Home not found." });

    const name = clean(guest.name, 80);
    const phone = normalizePhone(guest.phone);
    const email = clean(guest.email, 120);
    const notes = clean(guest.notes, 500);
    if (name.length < 2) return res.status(400).json({ error: "Please enter your full name." });
    if (!validPhone(phone)) return res.status(400).json({ error: "Please enter a valid 10-digit mobile number." });
    if (!validEmail(email)) return res.status(400).json({ error: "Please enter a valid email address." });

    const availability = checkAvailability(property, checkIn, checkOut, guests);
    if (!availability.available) return res.status(409).json({ error: availability.reason });

    let quote;
    try {
      quote = calculateQuote(property, checkIn, checkOut, guests, addons);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const localOrderId = randomId("ORD-");
    const pending = {
      id: localOrderId,
      createdAt: Date.now(),
      propertyId,
      checkIn,
      checkOut,
      guests: Number(guests),
      addons,
      guest: { name, phone, email, notes },
      quote,
      amount: quote.total * 100
    };

    if (DEMO_PAYMENT) {
      pendingOrders.set(localOrderId, pending);
      return res.status(201).json({
        demo: true,
        orderId: localOrderId,
        amount: quote.total,
        currency: "INR",
        quote,
        message: "Demo payment order created."
      });
    }

    const receipt = localOrderId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 40);
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64"),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ amount: quote.total * 100, currency: "INR", receipt, notes: { property: property.name, checkIn, checkOut } })
    });
    const order = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(502).json({ error: order?.error?.description || "Could not create Razorpay order." });

    pending.razorpayOrderId = order.id;
    pendingOrders.set(order.id, pending);
    res.status(201).json({ demo: false, orderId: order.id, amount: quote.total, currency: "INR", keyId: RAZORPAY_KEY_ID, quote });
  } catch (error) {
    next(error);
  }
});

app.post("/api/payments/verify", async (req, res, next) => {
  try {
    const { demoOrderId, razorpay_order_id, razorpay_payment_id, razorpay_signature, simulateFailure } = req.body;
    let pending = demoOrderId ? pendingOrders.get(demoOrderId) : pendingOrders.get(razorpay_order_id);
    if (!pending) return res.status(404).json({ error: "Payment order not found or already used. Please try again." });
    if (Date.now() - pending.createdAt > 30 * 60 * 1000) {
      pendingOrders.delete(demoOrderId || razorpay_order_id);
      return res.status(410).json({ error: "Payment session expired. Please try again." });
    }

    if (DEMO_PAYMENT) {
      if (simulateFailure) {
        pendingOrders.delete(demoOrderId);
        return res.status(402).json({ error: "Demo payment failed. No amount was charged." });
      }
      if (!demoOrderId) return res.status(400).json({ error: "Demo order id is required." });
    } else {
      const expected = crypto
        .createHmac("sha256", RAZORPAY_KEY_SECRET)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest("hex");
      const received = Buffer.from(String(razorpay_signature || ""));
      const valid = received.length === Buffer.byteLength(expected) && crypto.timingSafeEqual(Buffer.from(expected), received);
      if (!valid) return res.status(400).json({ error: "Payment signature verification failed." });
    }

    const property = properties.find((item) => item.id === pending.propertyId);
    if (!property) return res.status(404).json({ error: "Home not found." });
    const availability = checkAvailability(property, pending.checkIn, pending.checkOut, pending.guests);
    if (!availability.available) return res.status(409).json({ error: availability.reason });

    const booking = {
      id: bookingRef(),
      status: "confirmed",
      createdAt: new Date().toISOString(),
      propertyId: property.id,
      propertyName: property.name,
      propertyLocation: property.location,
      propertyImage: property.image,
      checkIn: pending.checkIn,
      checkOut: pending.checkOut,
      nights: pending.quote.nights,
      guests: pending.guests,
      addons: pending.addons,
      guest: pending.guest,
      quote: pending.quote,
      payment: {
        provider: DEMO_PAYMENT ? "demo" : "razorpay",
        orderId: DEMO_PAYMENT ? pending.id : razorpay_order_id,
        paymentId: DEMO_PAYMENT ? randomId("pay_demo_") : razorpay_payment_id,
        amount: pending.quote.total,
        currency: "INR"
      }
    };
    booking.whatsapp = await notifyBooking(booking);

    const bookings = read(BOOKINGS_FILE);
    bookings.unshift(booking);
    write(BOOKINGS_FILE, bookings);
    pendingOrders.delete(demoOrderId || razorpay_order_id);

    res.status(201).json({ booking });
  } catch (error) {
    next(error);
  }
});

function requireAdmin(req, res, next) {
  const key = req.get("x-admin-key") || req.query.key;
  if (key !== ADMIN_KEY) return res.status(401).json({ error: "Unauthorized." });
  next();
}

app.get("/api/admin/bookings", requireAdmin, (req, res) => {
  res.json({ bookings: read(BOOKINGS_FILE) });
});

app.get("/api/admin/inquiries", requireAdmin, (req, res) => {
  res.json({ inquiries: read(INQUIRIES_FILE) });
});

app.get("/api/admin/inbox", requireAdmin, (req, res) => {
  res.json({ messages: read(INBOX_FILE) });
});

app.get("/api/whatsapp/webhook", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === WA_VERIFY_TOKEN) {
    return res.send(req.query["hub.challenge"]);
  }
  res.status(403).send("Forbidden");
});

app.post("/api/whatsapp/webhook", (req, res) => {
  const messages = req.body?.entry?.flatMap((entry) => entry.changes?.flatMap((change) => change.value?.messages || []) || []) || [];
  const inbox = read(INBOX_FILE);
  for (const message of messages) {
    const text = message.text?.body || message.button?.text || "[media message]";
    inbox.unshift({
      id: message.id || randomId("WA-"),
      from: message.from,
      name: req.body?.entry?.[0]?.changes?.[0]?.value?.contacts?.[0]?.profile?.name || "WhatsApp guest",
      text,
      type: message.type,
      receivedAt: new Date().toISOString(),
      status: "new"
    });
  }
  if (messages.length) write(INBOX_FILE, inbox);
  res.sendStatus(200);
});

app.get("/api/health", (req, res) => res.json({ ok: true, demoPayment: DEMO_PAYMENT }));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found." });
  res.sendFile(path.join(__dirname, "docs", "index.html"));
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

const pendingOrders = new Map();
app.listen(PORT, () => {
  console.log(`\n  Lumai Ghar running → http://localhost:${PORT}`);
  console.log(`  Payments: ${DEMO_PAYMENT ? "DEMO MODE (no Razorpay account needed)" : "Razorpay live keys"}`);
  console.log(`  Host WhatsApp: ${HOST_WHATSAPP}`);
  console.log(`  Admin API key: ${ADMIN_KEY}\n`);
});
