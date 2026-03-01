const express = require("express");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const fs = require("fs");
const { MongoClient } = require("mongodb");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const raw = fs.readFileSync(filePath, "utf8");
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      return;
    }

    const separator = trimmed.indexOf("=");
    if (separator <= 0) {
      return;
    }

    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  });
}

function isConfiguredValue(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  // Ignore placeholder-like values from sample env files.
  if (
    normalized.includes("xxxxxxxx") ||
    normalized.includes("replace_with") ||
    normalized.includes("your_")
  ) {
    return false;
  }

  return true;
}

loadEnvFile(path.join(__dirname, ".env"));

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

const rawMongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const MONGODB_URI = String(rawMongoUri).trim().replace(/^['\"]|['\"]$/g, "");
const MONGODB_DB = process.env.MONGODB_DB || "jazz_perfume_store";

const JWT_SECRET = (process.env.JWT_SECRET || "change_me_before_production").trim();
const AUTH_TOKEN_TTL_HOURS = Number(process.env.AUTH_TOKEN_TTL_HOURS) || 24 * 7;

const RAZORPAY_KEY_ID = (process.env.RAZORPAY_KEY_ID || "").trim();
const RAZORPAY_KEY_SECRET = (process.env.RAZORPAY_KEY_SECRET || "").trim();
const RAZORPAY_ENABLED = isConfiguredValue(RAZORPAY_KEY_ID) && isConfiguredValue(RAZORPAY_KEY_SECRET);

const seedProducts = [
  {
    id: 1,
    name: "Aqua Blue",
    description: "Fresh aquatic fragrance profile",
    image_file: "p1.jpg",
    price_inr: 799,
  },
  {
    id: 2,
    name: "Sandal Classic",
    description: "Warm sandalwood-inspired scent",
    image_file: "p2.jpg",
    price_inr: 599,
  },
  {
    id: 3,
    name: "Coco Chanel",
    description: "Elegant premium fragrance profile",
    image_file: "p3.jpg",
    price_inr: 1299,
  },
  {
    id: 4,
    name: "Royal Blue",
    description: "Bold and long-lasting scent",
    image_file: "p4.jpg",
    price_inr: 1299,
  },
];

let mongoClient = null;
let productsCollection = null;
let ordersCollection = null;
let usersCollection = null;
const RAZORPAY_CHECK_TTL_MS = 5 * 60 * 1000;
const razorpayCredentialState = {
  last_checked_at_ms: 0,
  valid: null,
  message: null,
};

app.use(express.json());

const TOKEN_HEADER = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));

function toBase64Url(value) {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}

function secureEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function toUrlSafeBase64(value) {
  return String(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function signRawToken(raw) {
  return toUrlSafeBase64(crypto.createHmac("sha256", JWT_SECRET).update(raw).digest("base64"));
}

function signToken(payload) {
  const nowInSeconds = Math.floor(Date.now() / 1000);
  const body = {
    ...payload,
    iat: nowInSeconds,
    exp: nowInSeconds + AUTH_TOKEN_TTL_HOURS * 60 * 60,
  };
  const tokenPayload = toBase64Url(JSON.stringify(body));
  const raw = `${TOKEN_HEADER}.${tokenPayload}`;
  const signature = signRawToken(raw);
  return `${raw}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string") {
    throw new Error("Missing token.");
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid token format.");
  }

  const [header, payload, signature] = parts;
  const raw = `${header}.${payload}`;
  const expectedSignature = signRawToken(raw);
  if (!secureEqual(expectedSignature, signature)) {
    throw new Error("Invalid token signature.");
  }

  const parsedPayload = JSON.parse(fromBase64Url(payload));
  if (!parsedPayload.exp || parsedPayload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Token expired.");
  }

  return parsedPayload;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function validatePassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") {
    return false;
  }

  const [salt, existingHash] = storedHash.split(":");
  if (!salt || !existingHash) {
    return false;
  }

  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return secureEqual(hash, existingHash);
}

function generateOrderCode() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.floor(Math.random() * 1e6)
    .toString()
    .padStart(6, "0");
  return `JAZZ-${stamp}-${rand}`;
}

function generateUserCode() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.floor(Math.random() * 1e5)
    .toString()
    .padStart(5, "0");
  return `USR-${stamp}-${rand}`;
}

function sanitizeName(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().replace(/\s+/g, " ");
}

function sanitizeEmail(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function sanitizeCustomer(customer, fallbackUser) {
  const incoming = customer && typeof customer === "object" ? customer : {};
  const fullName = sanitizeName(incoming.full_name || fallbackUser?.full_name || "");

  if (!fullName) {
    return null;
  }

  const email = sanitizeEmail(incoming.email || fallbackUser?.email || "");

  return {
    full_name: fullName,
    email: email || null,
    phone: typeof incoming.phone === "string" ? incoming.phone.trim() : null,
    address_line: typeof incoming.address_line === "string" ? incoming.address_line.trim() : null,
    city: typeof incoming.city === "string" ? incoming.city.trim() : null,
    state: typeof incoming.state === "string" ? incoming.state.trim() : null,
    postal_code: typeof incoming.postal_code === "string" ? incoming.postal_code.trim() : null,
    country: typeof incoming.country === "string" ? incoming.country.trim() : null,
  };
}

function toPublicUser(user) {
  if (!user) {
    return null;
  }

  return {
    user_id: user.user_id,
    full_name: user.full_name,
    email: user.email,
    created_at: user.created_at,
  };
}

function getBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== "string") {
    return null;
  }

  const [scheme, token] = authHeader.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) {
    return null;
  }
  return token.trim();
}

async function authenticate(req, res, next) {
  const token = getBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: "Authorization token is required." });
  }

  try {
    const payload = verifyToken(token);
    req.auth = {
      user_id: payload.user_id,
      email: payload.email,
      full_name: payload.full_name,
    };
    return next();
  } catch (error) {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
}

function normalizeRazorpayErrorMessage(rawMessage) {
  const message = String(rawMessage || "").trim();
  if (!message) {
    return "Failed to connect to Razorpay.";
  }

  if (message.toLowerCase() === "authentication failed") {
    return "Razorpay authentication failed. Check that RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are correct and from the same mode (both Test or both Live).";
  }

  return message;
}

function requestRazorpay(pathName, method, payload) {
  return new Promise((resolve, reject) => {
    if (!RAZORPAY_ENABLED) {
      reject(new Error("Razorpay is not configured on the server."));
      return;
    }

    const body = payload ? JSON.stringify(payload) : "";
    const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64");

    const request = https.request(
      {
        hostname: "api.razorpay.com",
        path: pathName,
        method,
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (response) => {
        let rawData = "";
        response.on("data", (chunk) => {
          rawData += chunk;
        });

        response.on("end", () => {
          let parsed = {};
          if (rawData) {
            try {
              parsed = JSON.parse(rawData);
            } catch (error) {
              reject(new Error("Failed to parse Razorpay response."));
              return;
            }
          }

          if (response.statusCode >= 200 && response.statusCode < 300) {
            resolve(parsed);
            return;
          }

          const providerError =
            parsed && parsed.error && parsed.error.description
              ? parsed.error.description
              : `Razorpay request failed with status ${response.statusCode}.`;
          reject(new Error(normalizeRazorpayErrorMessage(providerError)));
        });
      }
    );

    request.on("error", (error) => reject(new Error(normalizeRazorpayErrorMessage(error.message))));

    if (body) {
      request.write(body);
    }
    request.end();
  });
}

async function getRazorpayCredentialState(forceRefresh = false) {
  if (!RAZORPAY_ENABLED) {
    razorpayCredentialState.last_checked_at_ms = Date.now();
    razorpayCredentialState.valid = false;
    razorpayCredentialState.message = "Razorpay keys are not configured on the server.";
    return { ...razorpayCredentialState };
  }

  const now = Date.now();
  const recentlyChecked =
    razorpayCredentialState.last_checked_at_ms > 0 &&
    now - razorpayCredentialState.last_checked_at_ms < RAZORPAY_CHECK_TTL_MS;

  if (!forceRefresh && recentlyChecked && razorpayCredentialState.valid !== null) {
    return { ...razorpayCredentialState };
  }

  try {
    await requestRazorpay("/v1/orders?count=1", "GET");
    razorpayCredentialState.last_checked_at_ms = now;
    razorpayCredentialState.valid = true;
    razorpayCredentialState.message = null;
  } catch (error) {
    razorpayCredentialState.last_checked_at_ms = now;
    razorpayCredentialState.valid = false;
    razorpayCredentialState.message = normalizeRazorpayErrorMessage(error.message);
  }

  return { ...razorpayCredentialState };
}

async function initializeDatabase() {
  mongoClient = new MongoClient(MONGODB_URI);
  await mongoClient.connect();

  const db = mongoClient.db(MONGODB_DB);
  productsCollection = db.collection("products");
  ordersCollection = db.collection("orders");
  usersCollection = db.collection("users");

  await productsCollection.createIndex({ id: 1 }, { unique: true });
  await productsCollection.createIndex({ name: 1 }, { unique: true });
  await usersCollection.createIndex({ email: 1 }, { unique: true });
  await usersCollection.createIndex({ user_id: 1 }, { unique: true });
  await ordersCollection.createIndex({ order_code: 1 }, { unique: true });
  await ordersCollection.createIndex({ user_id: 1, placed_at: -1 });

  const productCount = await productsCollection.countDocuments();
  if (productCount === 0) {
    await productsCollection.insertMany(seedProducts);
  }
}

app.get("/api/health", async (req, res) => {
  const mongoReady = Boolean(productsCollection && ordersCollection && usersCollection);
  const credentialState = await getRazorpayCredentialState();
  res.json({
    ok: mongoReady,
    service: "jazz-perfume-backend",
    database: "mongodb",
    db_name: MONGODB_DB,
    auth_enabled: true,
    razorpay_enabled: RAZORPAY_ENABLED,
    razorpay_ready: credentialState.valid === true,
  });
});

app.post("/api/auth/register", async (req, res) => {
  const fullName = sanitizeName(req.body?.full_name || "");
  const email = sanitizeEmail(req.body?.email || "");
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (fullName.length < 2) {
    return res.status(400).json({ error: "Full name must be at least 2 characters." });
  }

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: "Valid email is required." });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }

  const user = {
    user_id: generateUserCode(),
    full_name: fullName,
    email,
    password_hash: hashPassword(password),
    created_at: new Date(),
    updated_at: new Date(),
  };

  try {
    await usersCollection.insertOne(user);
    const token = signToken({
      user_id: user.user_id,
      email: user.email,
      full_name: user.full_name,
    });

    return res.status(201).json({
      token,
      user: toPublicUser(user),
    });
  } catch (error) {
    if (error && error.code === 11000) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }

    return res.status(500).json({ error: "Failed to register user." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const email = sanitizeEmail(req.body?.email || "");
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  try {
    const user = await usersCollection.findOne({ email });
    if (!user || !validatePassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const token = signToken({
      user_id: user.user_id,
      email: user.email,
      full_name: user.full_name,
    });

    return res.json({
      token,
      user: toPublicUser(user),
    });
  } catch (error) {
    return res.status(500).json({ error: "Failed to sign in." });
  }
});

app.get("/api/auth/me", authenticate, async (req, res) => {
  try {
    const user = await usersCollection.findOne(
      { user_id: req.auth.user_id },
      {
        projection: {
          _id: 0,
          user_id: 1,
          full_name: 1,
          email: 1,
          created_at: 1,
        },
      }
    );

    if (!user) {
      return res.status(404).json({ error: "User not found." });
    }

    return res.json({ user });
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch user profile." });
  }
});

app.get("/api/payments/config", async (req, res) => {
  const credentialState = await getRazorpayCredentialState();
  res.json({
    razorpay_enabled: RAZORPAY_ENABLED,
    razorpay_ready: credentialState.valid === true,
    razorpay_message: credentialState.valid === false ? credentialState.message : null,
    razorpay_key_id: RAZORPAY_ENABLED ? RAZORPAY_KEY_ID : null,
  });
});

app.post("/api/payments/razorpay/order", authenticate, async (req, res) => {
  if (!RAZORPAY_ENABLED) {
    return res.status(503).json({ error: "Razorpay is not configured on the server." });
  }

  const credentialState = await getRazorpayCredentialState(true);
  if (credentialState.valid !== true) {
    return res.status(503).json({
      error:
        credentialState.message ||
        "Razorpay is not ready. Check API keys and server configuration.",
    });
  }

  const amountInr = Number(req.body?.amount_inr);
  if (!Number.isInteger(amountInr) || amountInr <= 0) {
    return res.status(400).json({ error: "amount_inr must be a positive integer." });
  }

  const receipt =
    typeof req.body?.receipt === "string" && req.body.receipt.trim()
      ? req.body.receipt.trim().slice(0, 40)
      : `order_${Date.now()}`;

  try {
    const razorpayOrder = await requestRazorpay("/v1/orders", "POST", {
      amount: amountInr * 100,
      currency: "INR",
      receipt,
      notes: {
        user_id: req.auth.user_id,
        user_email: req.auth.email,
      },
    });

    return res.json({
      id: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      receipt: razorpayOrder.receipt,
      status: razorpayOrder.status,
    });
  } catch (error) {
    return res.status(502).json({ error: error.message || "Failed to create Razorpay order." });
  }
});

app.post("/api/payments/razorpay/verify", authenticate, async (req, res) => {
  if (!RAZORPAY_ENABLED) {
    return res.status(503).json({ error: "Razorpay is not configured on the server." });
  }

  const razorpayOrderId = String(req.body?.razorpay_order_id || "").trim();
  const razorpayPaymentId = String(req.body?.razorpay_payment_id || "").trim();
  const razorpaySignature = String(req.body?.razorpay_signature || "").trim();

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return res.status(400).json({ error: "Razorpay payment fields are required for verification." });
  }

  const generatedSignature = crypto
    .createHmac("sha256", RAZORPAY_KEY_SECRET)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  if (!secureEqual(generatedSignature, razorpaySignature)) {
    return res.status(400).json({ error: "Razorpay signature verification failed." });
  }

  return res.json({
    verified: true,
    payment_status: "PAID",
    payment_provider: "Razorpay",
    payment_reference: razorpayPaymentId,
  });
});

app.get("/api/products", async (req, res) => {
  try {
    const rows = await productsCollection
      .find(
        {},
        {
          projection: {
            _id: 0,
            id: 1,
            name: 1,
            description: 1,
            image_file: 1,
            price_inr: 1,
          },
        }
      )
      .sort({ id: 1 })
      .toArray();
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch products." });
  }
});

app.post("/api/orders", authenticate, async (req, res) => {
  const {
    customer,
    payment_method,
    payment_status,
    payment_provider,
    payment_reference,
    shipping_method,
    shipping_charge_inr,
    items,
  } = req.body || {};

  const normalizedPaymentMethod = typeof payment_method === "string" ? payment_method.trim() : "";
  const normalizedShippingMethod = typeof shipping_method === "string" ? shipping_method.trim() : "";

  if (!normalizedPaymentMethod || !normalizedShippingMethod) {
    return res.status(400).json({ error: "payment_method and shipping_method are required." });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "items must be a non-empty array." });
  }

  for (const item of items) {
    if (!Number.isInteger(item.product_id) || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      return res.status(400).json({ error: "Each item must include valid product_id and quantity." });
    }
  }

  const isRazorpayPayment = normalizedPaymentMethod.toLowerCase() === "razorpay";
  const normalizedPaymentStatus =
    typeof payment_status === "string" ? payment_status.trim().toUpperCase() : isRazorpayPayment ? "UNVERIFIED" : "PENDING";

  if (isRazorpayPayment && normalizedPaymentStatus !== "PAID") {
    return res.status(400).json({ error: "Razorpay orders must be verified before placing order." });
  }

  if (isRazorpayPayment && (typeof payment_reference !== "string" || !payment_reference.trim())) {
    return res.status(400).json({ error: "payment_reference is required for Razorpay orders." });
  }

  const shippingCharge =
    Number.isInteger(shipping_charge_inr) && shipping_charge_inr >= 0 ? shipping_charge_inr : 0;

  try {
    const uniqueProductIds = [...new Set(items.map((item) => item.product_id))];
    const products = await productsCollection
      .find(
        { id: { $in: uniqueProductIds } },
        { projection: { _id: 0, id: 1, name: 1, price_inr: 1 } }
      )
      .toArray();

    const productMap = new Map(products.map((product) => [product.id, product]));
    let subtotal = 0;
    const normalizedItems = [];

    for (const item of items) {
      const product = productMap.get(item.product_id);
      if (!product) {
        return res.status(400).json({ error: `Product not found: ${item.product_id}` });
      }

      const lineTotal = product.price_inr * item.quantity;
      subtotal += lineTotal;
      normalizedItems.push({
        product_id: product.id,
        product_name: product.name,
        quantity: item.quantity,
        unit_price_inr: product.price_inr,
        line_total_inr: lineTotal,
      });
    }

    const total = subtotal + shippingCharge;
    const customerData = sanitizeCustomer(customer, req.auth);

    if (!customerData) {
      return res.status(400).json({ error: "Customer full name is required." });
    }

    const paymentReferenceText =
      typeof payment_reference === "string" && payment_reference.trim() ? payment_reference.trim() : null;

    let orderCode = generateOrderCode();
    let inserted = false;

    for (let attempt = 0; attempt < 3 && !inserted; attempt += 1) {
      try {
        await ordersCollection.insertOne({
          order_code: orderCode,
          user_id: req.auth.user_id,
          user_email: req.auth.email,
          customer: customerData,
          payment_method: normalizedPaymentMethod,
          payment_provider:
            typeof payment_provider === "string" && payment_provider.trim()
              ? payment_provider.trim()
              : isRazorpayPayment
              ? "Razorpay"
              : "Offline",
          payment_status: normalizedPaymentStatus,
          payment_reference: paymentReferenceText,
          shipping_method: normalizedShippingMethod,
          shipping_charge_inr: shippingCharge,
          subtotal_inr: subtotal,
          total_inr: total,
          status: "PLACED",
          placed_at: new Date(),
          items: normalizedItems,
        });
        inserted = true;
      } catch (error) {
        if (error && error.code === 11000 && attempt < 2) {
          orderCode = generateOrderCode();
          continue;
        }
        throw error;
      }
    }

    return res.status(201).json({
      order_code: orderCode,
      payment_status: normalizedPaymentStatus,
      payment_reference: paymentReferenceText,
      subtotal_inr: subtotal,
      shipping_charge_inr: shippingCharge,
      total_inr: total,
      items: normalizedItems,
    });
  } catch (error) {
    return res.status(500).json({ error: "Failed to place order." });
  }
});

app.get("/api/orders", authenticate, async (req, res) => {
  try {
    const orders = await ordersCollection
      .find(
        { user_id: req.auth.user_id },
        {
          projection: {
            _id: 0,
            order_code: 1,
            payment_method: 1,
            payment_status: 1,
            shipping_method: 1,
            total_inr: 1,
            status: 1,
            placed_at: 1,
          },
        }
      )
      .sort({ placed_at: -1 })
      .limit(20)
      .toArray();

    return res.json(orders);
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch orders." });
  }
});

app.get("/api/orders/:orderCode", authenticate, async (req, res) => {
  try {
    const order = await ordersCollection.findOne(
      { order_code: req.params.orderCode, user_id: req.auth.user_id },
      {
        projection: {
          _id: 0,
          order_code: 1,
          customer: 1,
          payment_method: 1,
          payment_provider: 1,
          payment_status: 1,
          payment_reference: 1,
          shipping_method: 1,
          shipping_charge_inr: 1,
          subtotal_inr: 1,
          total_inr: 1,
          status: 1,
          placed_at: 1,
          items: 1,
        },
      }
    );

    if (!order) {
      return res.status(404).json({ error: "Order not found." });
    }

    return res.json(order);
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch order." });
  }
});

app.get("/api/customers/:orderCode", authenticate, async (req, res) => {
  try {
    const order = await ordersCollection.findOne(
      { order_code: req.params.orderCode, user_id: req.auth.user_id },
      {
        projection: {
          _id: 0,
          order_code: 1,
          customer: 1,
          placed_at: 1,
        },
      }
    );

    if (!order) {
      return res.status(404).json({ error: "Order not found." });
    }

    return res.json(order);
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch customer details." });
  }
});

app.use(express.static(PUBLIC_DIR));

app.get("/", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.get("/index.html", (req, res) => {
  res.redirect(301, "/");
});

app.get("/about", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "about.html"));
});

app.get("/contact", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "contact.html"));
});

app.get("/FOGG.html", (req, res) => {
  res.redirect(301, "/");
});

app.get(["/About Us.html", "/About%20Us.html"], (req, res) => {
  res.redirect(301, "/about");
});

app.get("/Contact.html", (req, res) => {
  res.redirect(301, "/contact");
});

async function startServer() {
  try {
    await initializeDatabase();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`Connected to MongoDB: ${MONGODB_URI}/${MONGODB_DB}`);
      console.log(`Razorpay enabled: ${RAZORPAY_ENABLED}`);
    });
  } catch (error) {
    console.error("Failed to connect to MongoDB:", error.message);
    process.exit(1);
  }
}

startServer();
