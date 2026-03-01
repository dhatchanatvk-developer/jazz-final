const AUTH_TOKEN_STORAGE_KEY = "jazz_auth_token";
const AUTH_USER_STORAGE_KEY = "jazz_auth_user";
const CART_STORAGE_KEY = "jazz_cart";

const productSearchInput = document.getElementById("productSearch");
const productGrid = document.getElementById("productGrid");
const catalogMessage = document.getElementById("catalogMessage");

const cartCounter = document.getElementById("cartCounter");
const cartItemsList = document.getElementById("cartItems");
const cartTotal = document.getElementById("cartTotal");
const checkoutTotal = document.getElementById("checkoutTotal");
const clearCartBtn = document.getElementById("clearCartBtn");
const buyNowBtn = document.getElementById("buyNowBtn");
const checkoutMessage = document.getElementById("checkoutMessage");

const customerNameInput = document.getElementById("customerName");
const customerPhoneInput = document.getElementById("customerPhone");
const customerEmailInput = document.getElementById("customerEmail");
const customerAddressInput = document.getElementById("customerAddress");
const customerCityInput = document.getElementById("customerCity");
const customerStateInput = document.getElementById("customerState");
const customerPostalCodeInput = document.getElementById("customerPostalCode");
const customerCountryInput = document.getElementById("customerCountry");

const paymentOptionCards = Array.from(document.querySelectorAll("[data-type='payment']"));
const shippingOptionCards = Array.from(document.querySelectorAll("[data-type='shipping']"));
const razorpayOption = document.getElementById("razorpayOption");

const billSection = document.getElementById("billSection");
const billNumber = document.getElementById("billNumber");
const billDate = document.getElementById("billDate");
const billPayment = document.getElementById("billPayment");
const billShipping = document.getElementById("billShipping");
const billCustomer = document.getElementById("billCustomer");
const billItems = document.getElementById("billItems");
const billSubtotal = document.getElementById("billSubtotal");
const billShippingCharge = document.getElementById("billShippingCharge");
const billGrandTotal = document.getElementById("billGrandTotal");
const printBillBtn = document.getElementById("printBillBtn");
const newOrderBtn = document.getElementById("newOrderBtn");

const orderLookupInput = document.getElementById("orderLookupInput");
const getCustomerBtn = document.getElementById("getCustomerBtn");
const customerLookupMessage = document.getElementById("customerLookupMessage");
const customerLookupResult = document.getElementById("customerLookupResult");

const authGreeting = document.getElementById("authGreeting");
const authActionBtn = document.getElementById("authActionBtn");
const logoutBtn = document.getElementById("logoutBtn");
const authModal = document.getElementById("authModal");
const closeAuthModalBtn = document.getElementById("closeAuthModal");
const authTitle = document.getElementById("authTitle");
const authForm = document.getElementById("authForm");
const authFullNameInput = document.getElementById("authFullName");
const authEmailInput = document.getElementById("authEmail");
const authPasswordInput = document.getElementById("authPassword");
const authSubmitBtn = document.getElementById("authSubmitBtn");
const toggleAuthModeBtn = document.getElementById("toggleAuthMode");
const authMessage = document.getElementById("authMessage");

const state = {
    products: [],
    filteredProducts: [],
    cart: loadCartFromStorage(),
    selectedPayment: "",
    selectedShipping: "",
    selectedShippingCharge: 0,
    authToken: loadAuthToken(),
    currentUser: loadCurrentUser(),
    authMode: "login",
    razorpayConfig: {
        razorpay_enabled: false,
        razorpay_key_id: null,
    },
    backendSupportsAuth: true,
};

function formatInr(value) {
    return `Rs ${Number(value).toLocaleString("en-IN")}`;
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    }[char]));
}

function loadCartFromStorage() {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) {
        return [];
    }

    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        return [];
    }
}

function saveCartToStorage() {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
}

function loadAuthToken() {
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || "";
}

function loadCurrentUser() {
    const raw = localStorage.getItem(AUTH_USER_STORAGE_KEY);
    if (!raw) {
        return null;
    }

    try {
        return JSON.parse(raw);
    } catch (error) {
        return null;
    }
}

function saveAuthSession(token, user) {
    state.authToken = token;
    state.currentUser = user;
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
}

function clearAuthSession() {
    state.authToken = "";
    state.currentUser = null;
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    localStorage.removeItem(AUTH_USER_STORAGE_KEY);
}

function setStatus(node, message) {
    if (node) {
        node.textContent = message;
    }
}

async function apiFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (state.authToken) {
        headers.set("Authorization", `Bearer ${state.authToken}`);
    }

    if (options.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }

    const response = await fetch(url, {
        ...options,
        headers,
    });

    const isJson = response.headers.get("content-type")?.includes("application/json");
    const data = isJson ? await response.json() : {};

    if (!response.ok) {
        const errorMessage = data && data.error ? data.error : `Request failed (${response.status})`;
        const error = new Error(errorMessage);
        error.status = response.status;
        throw error;
    }

    return data;
}

function getCartQuantity() {
    return state.cart.reduce((sum, item) => sum + item.quantity, 0);
}

function getCartSubtotal() {
    return state.cart.reduce((sum, item) => sum + item.quantity * item.price_inr, 0);
}

function getPayableAmount() {
    return getCartSubtotal() + state.selectedShippingCharge;
}

function syncAuthUi() {
    const isLoggedIn = Boolean(state.authToken && state.currentUser);

    if (authGreeting) {
        authGreeting.textContent = isLoggedIn ? state.currentUser.full_name : "Guest";
    }

    if (authActionBtn) {
        authActionBtn.textContent = isLoggedIn ? "Account" : "Sign In";
    }

    if (logoutBtn) {
        logoutBtn.classList.toggle("hidden", !isLoggedIn);
    }

    if (customerNameInput && state.currentUser?.full_name) {
        customerNameInput.value = state.currentUser.full_name;
    }

    if (customerEmailInput && state.currentUser?.email) {
        customerEmailInput.value = state.currentUser.email;
    }
}

function openAuthModal(mode) {
    if (!authModal) {
        return;
    }

    state.authMode = mode === "register" ? "register" : "login";
    authModal.classList.remove("hidden");
    authModal.setAttribute("aria-hidden", "false");

    const isRegister = state.authMode === "register";
    if (authTitle) {
        authTitle.textContent = isRegister ? "Create Account" : "Sign In";
    }
    if (authSubmitBtn) {
        authSubmitBtn.textContent = isRegister ? "Register" : "Sign In";
    }
    if (toggleAuthModeBtn) {
        toggleAuthModeBtn.textContent = isRegister ? "Already have an account? Sign in" : "Need an account? Register";
    }
    if (authFullNameInput) {
        authFullNameInput.classList.toggle("hidden", !isRegister);
        authFullNameInput.toggleAttribute("required", isRegister);
    }

    setStatus(authMessage, "");
}

function closeAuthModal() {
    if (!authModal) {
        return;
    }

    authModal.classList.add("hidden");
    authModal.setAttribute("aria-hidden", "true");
    setStatus(authMessage, "");
}

function clearCheckoutSelections() {
    paymentOptionCards.forEach((card) => card.classList.remove("option-card-active"));
    shippingOptionCards.forEach((card) => card.classList.remove("option-card-active"));
    state.selectedPayment = "";
    state.selectedShipping = "";
    state.selectedShippingCharge = 0;
}

function renderPayable() {
    if (checkoutTotal) {
        checkoutTotal.textContent = `Payable: ${formatInr(getPayableAmount())}`;
    }
}

function renderCart() {
    if (!cartItemsList || !cartCounter || !cartTotal) {
        return;
    }

    cartItemsList.innerHTML = "";

    if (state.cart.length === 0) {
        const emptyItem = document.createElement("li");
        emptyItem.className = "cart-item";
        emptyItem.textContent = "Your cart is empty.";
        cartItemsList.appendChild(emptyItem);
    } else {
        state.cart.forEach((item) => {
            const li = document.createElement("li");
            li.className = "cart-item";
            li.innerHTML = `
                <span>${escapeHtml(item.name)} x ${item.quantity} (${formatInr(item.price_inr)})</span>
                <button class="btn btn-outline" type="button" data-remove-id="${item.id}">Remove</button>
            `;
            cartItemsList.appendChild(li);
        });
    }

    cartCounter.textContent = `Cart ${getCartQuantity()}`;
    cartTotal.textContent = `Subtotal: ${formatInr(getCartSubtotal())}`;
    renderPayable();
}

function addToCart(productId) {
    const product = state.products.find((item) => item.id === productId);
    if (!product) {
        return;
    }

    const existing = state.cart.find((item) => item.id === product.id);
    if (existing) {
        existing.quantity += 1;
    } else {
        state.cart.push({
            id: product.id,
            name: product.name,
            price_inr: product.price_inr,
            quantity: 1,
        });
    }

    saveCartToStorage();
    renderCart();
}

function removeFromCart(productId) {
    state.cart = state.cart
        .map((item) => {
            if (item.id !== productId) {
                return item;
            }
            return {
                ...item,
                quantity: item.quantity - 1,
            };
        })
        .filter((item) => item.quantity > 0);

    saveCartToStorage();
    renderCart();
}

function renderProducts() {
    if (!productGrid) {
        return;
    }

    productGrid.innerHTML = "";

    if (!state.filteredProducts.length) {
        productGrid.innerHTML = '<p class="status-message">No perfumes match your search.</p>';
        return;
    }

    state.filteredProducts.forEach((product) => {
        const card = document.createElement("article");
        card.className = "product-card";
        card.innerHTML = `
            <img class="product-image" src="images/${encodeURIComponent(product.image_file)}" alt="${escapeHtml(product.name)}">
            <div class="product-body">
                <h3>${escapeHtml(product.name)}</h3>
                <p>${escapeHtml(product.description || "Premium fragrance blend")}</p>
                <p class="product-price">${formatInr(product.price_inr)}</p>
                <button type="button" class="btn btn-primary" data-add-product-id="${product.id}">Add to Cart</button>
            </div>
        `;
        productGrid.appendChild(card);
    });
}

function filterProducts(query) {
    const normalized = query.trim().toLowerCase();
    state.filteredProducts = state.products.filter((item) => {
        if (!normalized) {
            return true;
        }
        return item.name.toLowerCase().includes(normalized);
    });

    renderProducts();
}

function getCustomerPayload() {
    const fullName = customerNameInput?.value.trim() || state.currentUser?.full_name || "";
    if (!fullName) {
        return null;
    }

    return {
        full_name: fullName,
        phone: customerPhoneInput?.value.trim() || "",
        email: customerEmailInput?.value.trim() || state.currentUser?.email || "",
        address_line: customerAddressInput?.value.trim() || "",
        city: customerCityInput?.value.trim() || "",
        state: customerStateInput?.value.trim() || "",
        postal_code: customerPostalCodeInput?.value.trim() || "",
        country: customerCountryInput?.value.trim() || "",
    };
}

function renderBill(orderData, customerPayload) {
    if (
        !billSection ||
        !billNumber ||
        !billDate ||
        !billPayment ||
        !billShipping ||
        !billCustomer ||
        !billItems ||
        !billSubtotal ||
        !billShippingCharge ||
        !billGrandTotal
    ) {
        return;
    }

    billNumber.textContent = `Order: ${orderData.order_code}`;
    billDate.textContent = `Date: ${new Date().toLocaleString()}`;
    billPayment.textContent = `Payment: ${orderData.payment_method || state.selectedPayment}`;
    billShipping.textContent = `Shipping: ${state.selectedShipping}`;
    billCustomer.textContent = `Customer: ${customerPayload.full_name}`;

    billItems.innerHTML = "";
    orderData.items.forEach((item) => {
        const li = document.createElement("li");
        li.innerHTML = `<span>${escapeHtml(item.product_name)} x ${item.quantity}</span><span>${formatInr(item.line_total_inr)}</span>`;
        billItems.appendChild(li);
    });

    billSubtotal.textContent = `Subtotal: ${formatInr(orderData.subtotal_inr)}`;
    billShippingCharge.textContent = `Shipping: ${formatInr(orderData.shipping_charge_inr)}`;
    billGrandTotal.textContent = `Grand Total: ${formatInr(orderData.total_inr)}`;

    billSection.classList.add("bill-visible");
    billSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderCustomerLookup(order) {
    if (!customerLookupResult) {
        return;
    }

    const customer = order?.customer;
    if (!customer) {
        customerLookupResult.innerHTML = '<p class="status-message">No customer details in this order.</p>';
        return;
    }

    const rows = [
        ["Order ID", order.order_code],
        ["Name", customer.full_name || "-"],
        ["Email", customer.email || "-"],
        ["Phone", customer.phone || "-"],
        ["Address", customer.address_line || "-"],
        ["City", customer.city || "-"],
        ["State", customer.state || "-"],
        ["Postal", customer.postal_code || "-"],
        ["Country", customer.country || "-"],
    ]
        .map(([label, value]) => `<li><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></li>`)
        .join("");

    customerLookupResult.innerHTML = `<ul class="lookup-list">${rows}</ul>`;
}

async function loadProducts() {
    try {
        const products = await apiFetch("/api/products");
        state.products = Array.isArray(products) ? products : [];
        state.filteredProducts = [...state.products];
        renderProducts();
        setStatus(catalogMessage, `${state.products.length} perfumes available.`);
    } catch (error) {
        setStatus(catalogMessage, error.message || "Unable to load products.");
    }
}

async function loadPaymentConfig() {
    try {
        const config = await apiFetch("/api/payments/config");
        state.razorpayConfig = {
            razorpay_enabled: Boolean(config.razorpay_enabled),
            razorpay_key_id: config.razorpay_key_id,
        };

        if (razorpayOption && !state.razorpayConfig.razorpay_enabled) {
            razorpayOption.classList.add("option-card-disabled");
            razorpayOption.dataset.disabled = "true";
            const subNode = razorpayOption.querySelector(".option-sub");
            if (subNode) {
                subNode.textContent = "Unavailable until server keys are added";
            }
        }
    } catch (error) {
        state.razorpayConfig = {
            razorpay_enabled: false,
            razorpay_key_id: null,
        };
    }
}

async function validateSession() {
    if (!state.authToken) {
        return;
    }

    try {
        const profile = await apiFetch("/api/auth/me");
        if (profile?.user) {
            state.currentUser = profile.user;
            localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(profile.user));
        }
    } catch (error) {
        clearAuthSession();
    }
}

async function checkBackendCapabilities() {
    try {
        const health = await apiFetch("/api/health");
        state.backendSupportsAuth = Boolean(health && health.auth_enabled === true);
    } catch (error) {
        state.backendSupportsAuth = true;
    }
}

async function submitAuth(event) {
    event.preventDefault();

    if (!state.backendSupportsAuth) {
        setStatus(authMessage, "Backend is outdated. Restart server with latest code to enable sign in.");
        return;
    }

    const email = authEmailInput?.value.trim() || "";
    const password = authPasswordInput?.value || "";
    const fullName = authFullNameInput?.value.trim() || "";
    const isRegister = state.authMode === "register";

    if (!email || !password || (isRegister && !fullName)) {
        setStatus(authMessage, "Please complete all required fields.");
        return;
    }

    authSubmitBtn.disabled = true;
    try {
        const endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
        const payload = isRegister
            ? { full_name: fullName, email, password }
            : { email, password };

        const data = await apiFetch(endpoint, {
            method: "POST",
            body: JSON.stringify(payload),
        });

        saveAuthSession(data.token, data.user);
        syncAuthUi();
        setStatus(checkoutMessage, `Signed in as ${data.user.full_name}.`);
        closeAuthModal();

        authForm.reset();
        if (state.authMode === "register" && authFullNameInput) {
            authFullNameInput.classList.remove("hidden");
        }
    } catch (error) {
        if (error.status === 404) {
            setStatus(authMessage, "Sign-in API missing. Restart backend with the latest server code.");
        } else {
            setStatus(authMessage, error.message || "Authentication failed.");
        }
    } finally {
        authSubmitBtn.disabled = false;
    }
}

function openRazorpayAndVerify(razorpayOrder, amountInr, customerPayload) {
    return new Promise((resolve, reject) => {
        if (!window.Razorpay || !state.razorpayConfig.razorpay_key_id) {
            reject(new Error("Razorpay SDK is not available."));
            return;
        }

        const options = {
            key: state.razorpayConfig.razorpay_key_id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            name: "JAZZ Perfumes",
            description: "Perfume purchase",
            order_id: razorpayOrder.id,
            prefill: {
                name: customerPayload.full_name || "",
                email: customerPayload.email || "",
                contact: customerPayload.phone || "",
            },
            theme: {
                color: "#0e7490",
            },
            modal: {
                ondismiss: () => {
                    reject(new Error("Payment popup closed before completion."));
                },
            },
            handler: async (response) => {
                try {
                    const verification = await apiFetch("/api/payments/razorpay/verify", {
                        method: "POST",
                        body: JSON.stringify({
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature,
                            amount_inr: amountInr,
                        }),
                    });
                    resolve(verification);
                } catch (error) {
                    reject(error);
                }
            },
        };

        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", (event) => {
            const description = event?.error?.description || "Payment failed.";
            reject(new Error(description));
        });
        rzp.open();
    });
}

async function placeOrder() {
    if (!state.currentUser || !state.authToken) {
        openAuthModal("login");
        setStatus(checkoutMessage, "Please sign in to place an order.");
        return;
    }

    if (!state.cart.length) {
        setStatus(checkoutMessage, "Add at least one product to continue.");
        return;
    }

    if (!state.selectedPayment) {
        setStatus(checkoutMessage, "Select a payment method.");
        return;
    }

    if (!state.selectedShipping) {
        setStatus(checkoutMessage, "Select a delivery speed.");
        return;
    }

    const customerPayload = getCustomerPayload();
    if (!customerPayload) {
        setStatus(checkoutMessage, "Customer full name is required.");
        return;
    }

    const subtotal = getCartSubtotal();
    const total = subtotal + state.selectedShippingCharge;
    const itemsForOrder = state.cart.map((item) => ({
        product_id: item.id,
        quantity: item.quantity,
    }));

    buyNowBtn.disabled = true;
    try {
        let paymentStatus = "PENDING";
        let paymentProvider = "Offline";
        let paymentReference = "";

        if (state.selectedPayment === "Razorpay") {
            if (!state.razorpayConfig.razorpay_enabled) {
                throw new Error("Razorpay is not enabled on this server yet.");
            }

            const razorpayOrder = await apiFetch("/api/payments/razorpay/order", {
                method: "POST",
                body: JSON.stringify({
                    amount_inr: total,
                    receipt: `jazz_${Date.now()}`,
                }),
            });

            const verification = await openRazorpayAndVerify(razorpayOrder, total, customerPayload);
            paymentStatus = verification.payment_status;
            paymentProvider = verification.payment_provider;
            paymentReference = verification.payment_reference;
        }

        const order = await apiFetch("/api/orders", {
            method: "POST",
            body: JSON.stringify({
                customer: customerPayload,
                payment_method: state.selectedPayment,
                payment_status: paymentStatus,
                payment_provider: paymentProvider,
                payment_reference: paymentReference,
                shipping_method: state.selectedShipping,
                shipping_charge_inr: state.selectedShippingCharge,
                items: itemsForOrder,
            }),
        });

        setStatus(
            checkoutMessage,
            `Order ${order.order_code} placed successfully. Total ${formatInr(order.total_inr)}.`
        );
        renderBill(
            {
                ...order,
                payment_method: state.selectedPayment,
            },
            customerPayload
        );

        state.cart = [];
        saveCartToStorage();
        renderCart();
        clearCheckoutSelections();
        renderPayable();
    } catch (error) {
        setStatus(checkoutMessage, error.message || "Failed to place order.");
    } finally {
        buyNowBtn.disabled = false;
    }
}

function bindEvents() {
    if (productSearchInput) {
        productSearchInput.addEventListener("input", () => {
            filterProducts(productSearchInput.value);
        });
    }

    if (productGrid) {
        productGrid.addEventListener("click", (event) => {
            const target = event.target;
            if (!(target instanceof HTMLButtonElement)) {
                return;
            }

            const rawId = target.dataset.addProductId;
            if (!rawId) {
                return;
            }

            const productId = Number(rawId);
            if (Number.isInteger(productId)) {
                addToCart(productId);
            }
        });
    }

    if (cartItemsList) {
        cartItemsList.addEventListener("click", (event) => {
            const target = event.target;
            if (!(target instanceof HTMLButtonElement)) {
                return;
            }

            const rawId = target.dataset.removeId;
            if (!rawId) {
                return;
            }

            const productId = Number(rawId);
            if (Number.isInteger(productId)) {
                removeFromCart(productId);
            }
        });
    }

    if (clearCartBtn) {
        clearCartBtn.addEventListener("click", () => {
            state.cart = [];
            saveCartToStorage();
            renderCart();
            clearCheckoutSelections();
            renderPayable();
            setStatus(checkoutMessage, "Cart cleared.");
        });
    }

    paymentOptionCards.forEach((card) => {
        card.addEventListener("click", () => {
            if (card.dataset.disabled === "true") {
                setStatus(checkoutMessage, "Razorpay is disabled on this deployment.");
                return;
            }

            paymentOptionCards.forEach((item) => item.classList.remove("option-card-active"));
            card.classList.add("option-card-active");
            state.selectedPayment = card.dataset.value || "";
        });
    });

    shippingOptionCards.forEach((card) => {
        card.addEventListener("click", () => {
            shippingOptionCards.forEach((item) => item.classList.remove("option-card-active"));
            card.classList.add("option-card-active");
            state.selectedShipping = card.dataset.value || "";
            state.selectedShippingCharge = Number(card.dataset.charge || 0);
            renderPayable();
        });
    });

    if (buyNowBtn) {
        buyNowBtn.addEventListener("click", placeOrder);
    }

    if (printBillBtn) {
        printBillBtn.addEventListener("click", () => window.print());
    }

    if (newOrderBtn) {
        newOrderBtn.addEventListener("click", () => {
            if (billSection) {
                billSection.classList.remove("bill-visible");
            }
            setStatus(checkoutMessage, "");
        });
    }

    if (getCustomerBtn) {
        getCustomerBtn.addEventListener("click", async () => {
            const orderCode = orderLookupInput?.value.trim() || "";
            if (!orderCode) {
                setStatus(customerLookupMessage, "Enter an order ID.");
                return;
            }

            if (!state.currentUser || !state.authToken) {
                openAuthModal("login");
                setStatus(customerLookupMessage, "Sign in to use order lookup.");
                return;
            }

            getCustomerBtn.disabled = true;
            try {
                const order = await apiFetch(`/api/customers/${encodeURIComponent(orderCode)}`);
                renderCustomerLookup(order);
                setStatus(customerLookupMessage, `Loaded customer details for ${order.order_code}.`);
            } catch (error) {
                if (customerLookupResult) {
                    customerLookupResult.innerHTML = "";
                }
                setStatus(customerLookupMessage, error.message || "Failed to fetch customer details.");
            } finally {
                getCustomerBtn.disabled = false;
            }
        });
    }

    if (authActionBtn) {
        authActionBtn.addEventListener("click", () => {
            if (state.currentUser) {
                openAuthModal("login");
                setStatus(authMessage, `Signed in as ${state.currentUser.email}`);
                return;
            }
            openAuthModal("login");
        });
    }

    if (logoutBtn) {
        logoutBtn.addEventListener("click", () => {
            clearAuthSession();
            syncAuthUi();
            setStatus(checkoutMessage, "You are signed out.");
        });
    }

    if (authForm) {
        authForm.addEventListener("submit", submitAuth);
    }

    if (toggleAuthModeBtn) {
        toggleAuthModeBtn.addEventListener("click", () => {
            openAuthModal(state.authMode === "login" ? "register" : "login");
        });
    }

    if (closeAuthModalBtn) {
        closeAuthModalBtn.addEventListener("click", closeAuthModal);
    }

    if (authModal) {
        authModal.addEventListener("click", (event) => {
            if (event.target === authModal) {
                closeAuthModal();
            }
        });
    }
}

async function init() {
    bindEvents();
    renderCart();
    syncAuthUi();

    await Promise.all([checkBackendCapabilities(), validateSession(), loadPaymentConfig(), loadProducts()]);

    syncAuthUi();
    renderPayable();
    if (!state.backendSupportsAuth) {
        setStatus(checkoutMessage, "Backend auth routes not available. Restart server to enable login.");
    }
}

init();
