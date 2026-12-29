// ======================================================
// W-BOT07 - IT BUSINESS WHATSAPP AGENT
// Powered by Baileys + GitHub Actions
// ======================================================

const {
    default: makeWASocket,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason,
    Browsers
} = require('@whiskeysockets/baileys');

const pino = require('pino');
const qrcode = require('qrcode-terminal');
const fs = require('fs');

// ======================================================
// BUSINESS SETTINGS - EDIT YOUR DETAILS HERE
// ======================================================

const SETTINGS = {

    BUSINESS_NAME: 'YOUR IT BUSINESS NAME',

    BUSINESS_TYPE: 'IT Services',

    CITY: 'NEW KARU',

    PHONE: '09039776311',

    BOT_NUMBER: '07071685757',

    OWNER_NUMBER: '',

    OPENING_HOURS: '24 HOURS',

    DELIVERY_TIME: 'Whenever the work is completed',

    DELIVERY_FEE: 0,

    FLOW: 'ORDER',

    PAYMENT_METHODS: {
        CASH: true,
        TRANSFER: true
    },

    ACCOUNT_NUMBER: '9039776311',

    ACCOUNT_NAME: 'ACCOUNT NAME TO BE CONFIRMED',

    BANK_NAME: 'BANK NAME TO BE CONFIRMED',

    SERVICES: [
        {
            name: 'Graphic Design',
            price: 15000
        },
        {
            name: 'Video Editing',
            price: 30000
        },
        {
            name: 'App Creation',
            price: 500000
        }
    ]

};

// ======================================================
// SYSTEM SETTINGS
// ======================================================

const SESSION_FOLDER = './session_bot';

const customers = new Map();

const processedMessages = new Set();

let reconnecting = false;

// ======================================================
// HELPER FUNCTIONS
// ======================================================

function money(amount) {
    return '₦' + Number(amount).toLocaleString('en-NG');
}

function normalizeNumber(number) {

    let n = String(number).replace(/\D/g, '');

    if (n.startsWith('0')) {
        n = '234' + n.substring(1);
    }

    return n;
}

function getCustomer(chat) {

    if (!customers.has(chat)) {

        customers.set(chat, {
            step: 'WELCOME',
            cart: [],
            payment: '',
            name: '',
            address: '',
            total: 0
        });

    }

    return customers.get(chat);
}

function resetCustomer(chat) {
    customers.delete(chat);
}

function createID(prefix) {

    return prefix +
        Date.now().toString(36).toUpperCase() +
        Math.random().toString(36).substring(2, 6).toUpperCase();

}

function formatCart(cart) {

    let output = '';

    cart.forEach(item => {

        output +=
            `${item.quantity}x ${item.name} - ${money(item.price * item.quantity)}\n`;

    });

    return output;

}

// ======================================================
// SEND MESSAGE SAFELY
// ======================================================

async function sendMessage(sock, chat, message) {

    try {

        await sock.sendMessage(chat, {
            text: message
        });

        console.log('Message sent:', chat);

    } catch (error) {

        console.error('SEND ERROR:', error.message);

    }

}

// ======================================================
// OWNER NOTIFICATION
// ======================================================

async function notifyOwner(sock, message) {

    try {

        if (!SETTINGS.OWNER_NUMBER) return;

        const number = normalizeNumber(SETTINGS.OWNER_NUMBER);

        await sock.sendMessage(number + '@s.whatsapp.net', {
            text: message
        });

        console.log('Owner notified.');

    } catch (error) {

        console.error('OWNER ALERT ERROR:', error.message);

    }

}

// ======================================================
// WELCOME MESSAGE
// ======================================================

function welcomeMessage() {

    return `
👋 Welcome to ${SETTINGS.BUSINESS_NAME}!

We provide professional IT services in ${SETTINGS.CITY}.

📞 Call: ${SETTINGS.PHONE}

🕒 Opening Hours: ${SETTINGS.OPENING_HOURS}

How can we help you today?

Reply with:

1️⃣ or MENU - View our services
2️⃣ or BOOK - Book an appointment
3️⃣ or INFO - Business information

Reply 0 to cancel at any time.
`;

}

// ======================================================
// MENU
// ======================================================

function menuMessage() {

    let message = `
🛍️ ${SETTINGS.BUSINESS_NAME} - OUR SERVICES

Here are our available services:

`;

    SETTINGS.SERVICES.forEach((service, index) => {

        message +=
            `${index + 1}. ${service.name} - ${money(service.price)}\n`;

    });

    message += `
━━━━━━━━━━━━━━━━

To order, send the service number.

Examples:

1 - Graphic Design
1x2 - Two Graphic Designs
1x2, 2, 3 - Multiple services

Reply 0 to cancel.
`;

    return message;

}

// ======================================================
// CART SUMMARY
// ======================================================

function cartSummary(customer) {

    let subtotal = customer.cart.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
    );

    let delivery = SETTINGS.DELIVERY_FEE;

    customer.total = subtotal + delivery;

    return `
🛒 YOUR ORDER SUMMARY

${formatCart(customer.cart)}

━━━━━━━━━━━━━━━━

Subtotal: ${money(subtotal)}

Delivery Fee: ${money(delivery)}

TOTAL: ${money(customer.total)}

━━━━━━━━━━━━━━━━

What would you like to do?

1. CONFIRM ORDER
2. ADD MORE SERVICES
0. CANCEL ORDER

`;

}

// ======================================================
// ADD ITEMS TO CART
// ======================================================

function addToCart(customer, input) {

    const entries = input.split(',');

    let added = 0;

    for (let entry of entries) {

        entry = entry.trim();

        const match = entry.match(/^(\d+)(?:x(\d+))?$/i);

        if (!match) continue;

        const number = parseInt(match[1]);

        const quantity = parseInt(match[2] || '1');

        if (
            number < 1 ||
            number > SETTINGS.SERVICES.length ||
            quantity < 1 ||
            quantity > 100
        ) continue;

        const service = SETTINGS.SERVICES[number - 1];

        const existing = customer.cart.find(
            item => item.name === service.name
        );

        if (existing) {

            existing.quantity += quantity;

        } else {

            customer.cart.push({
                name: service.name,
                price: service.price,
                quantity
            });

        }

        added++;

    }

    return added;

}

// ======================================================
// PAYMENT INFORMATION
// ======================================================

function paymentMessage(customer) {

    return `
💳 PAYMENT INFORMATION

Your order total is:

${money(customer.total)}

Choose your payment method:

1. Cash on Delivery

2. Bank Transfer

Reply with 1 or 2.
`;

}

// ======================================================
// BOOKING MENU
// ======================================================

function bookingMenu() {

    let message = `
📅 BOOK AN IT SERVICE

Choose the service you want:

`;

    SETTINGS.SERVICES.forEach((service, index) => {

        message +=
            `${index + 1}. ${service.name} - ${money(service.price)}\n`;

    });

    message += '\nReply with the service number.';

    return message;

}

// ======================================================
// MAIN MESSAGE HANDLER
// ======================================================

async function handleMessage(sock, chat, text, message) {

    try {

        const input = text.trim();

        const lower = input.toLowerCase();

        const customer = getCustomer(chat);

        console.log('Incoming:', chat, input);

        // GLOBAL CANCEL

        if (lower === '0' || lower === 'cancel') {

            resetCustomer(chat);

            await sendMessage(
                sock,
                chat,
                '❌ Your current operation has been cancelled.\n\nSend HI to start again.'
            );

            return;

        }

        // FIRST MESSAGE / WELCOME

        if (
            customer.step === 'WELCOME'
        ) {

            if (
                lower === '2' ||
                lower === 'book' ||
                lower === 'booking'
            ) {

                if (SETTINGS.FLOW !== 'BOOKING') {

                    await sendMessage(
                        sock,
                        chat,
                        'Booking is currently unavailable. Reply MENU to view our services.'
                    );

                    return;

                }

                customer.step = 'BOOKING_SERVICE';

                await sendMessage(
                    sock,
                    chat,
                    bookingMenu()
                );

                return;

            }

            if (
                lower === '3' ||
                lower === 'info'
            ) {

                await sendMessage(
                    sock,
                    chat,
                    `
🏢 ${SETTINGS.BUSINESS_NAME}

Business Type: ${SETTINGS.BUSINESS_TYPE}

Location: ${SETTINGS.CITY}

Phone: ${SETTINGS.PHONE}

Opening Hours: ${SETTINGS.OPENING_HOURS}

We provide professional IT solutions.

Reply MENU to see our services.
`
                );

                return;

            }

            if (
                lower === '1' ||
                lower === 'menu' ||
                lower === 'services' ||
                lower === 'order'
            ) {

                customer.step = 'MENU';

                await sendMessage(
                    sock,
                    chat,
                    menuMessage()
                );

                return;

            }

            await sendMessage(
                sock,
                chat,
                welcomeMessage()
            );

            return;

        }

        // MENU / ORDER SELECTION

        if (customer.step === 'MENU') {

            const added = addToCart(customer, input);

            if (!added) {

                await sendMessage(
                    sock,
                    chat,
                    'Please select a valid service number.\n\n' +
                    menuMessage()
                );

                return;

            }

            customer.step = 'CART';

            await sendMessage(
                sock,
                chat,
                cartSummary(customer)
            );

            return;

        }

        // CART CONFIRMATION

        if (customer.step === 'CART') {

            if (
                lower === '1' ||
                lower === 'confirm' ||
                lower === 'yes'
            ) {

                customer.step = 'PAYMENT';

                await sendMessage(
                    sock,
                    chat,
                    paymentMessage(customer)
                );

                return;

            }

            if (
                lower === '2' ||
                lower === 'add more' ||
                lower === 'more'
            ) {

                customer.step = 'MENU';

                await sendMessage(
                    sock,
                    chat,
                    menuMessage()
                );

                return;

            }

            // Allow adding more items directly.

            const added = addToCart(customer, input);

            if (added) {

                await sendMessage(
                    sock,
                    chat,
                    cartSummary(customer)
                );

                return;

            }

            await sendMessage(
                sock,
                chat,
                'Please reply:\n1 to confirm\n2 to add more\n0 to cancel.'
            );

            return;

        }

        // PAYMENT METHOD

        if (customer.step === 'PAYMENT') {

            if (
                lower === '1' ||
                lower.includes('cash')
            ) {

                if (!SETTINGS.PAYMENT_METHODS.CASH) {

                    await sendMessage(
                        sock,
                        chat,
                        'Cash payment is unavailable. Please choose bank transfer.'
                    );

                    return;

                }

                customer.payment = 'Cash on Delivery';

                customer.step = 'ADDRESS';

                await sendMessage(
                    sock,
                    chat,
                    '✅ Cash on Delivery selected.\n\nPlease send your full delivery address.'
                );

                return;

            }

            if (
                lower === '2' ||
                lower.includes('transfer') ||
                lower.includes('bank')
            ) {

                if (!SETTINGS.PAYMENT_METHODS.TRANSFER) {

                    await sendMessage(
                        sock,
                        chat,
                        'Bank transfer is unavailable. Please choose cash.'
                    );

                    return;

                }

                customer.payment = 'Bank Transfer';

                customer.step = 'PAYMENT_PROOF';

                await sendMessage(
                    sock,
                    chat,
                    `
🏦 BANK TRANSFER DETAILS

Bank: ${SETTINGS.BANK_NAME}

Account Number: ${SETTINGS.ACCOUNT_NUMBER}

Account Name: ${SETTINGS.ACCOUNT_NAME}

Amount: ${money(customer.total)}

After payment, send your payment screenshot or reply PAID.

Thank you! ❤️
`
                );

                return;

            }

            await sendMessage(
                sock,
                chat,
                'Please select:\n\n1. Cash on Delivery\n2. Bank Transfer'
            );

            return;

        }

        // PAYMENT SCREENSHOT / PAID

        if (customer.step === 'PAYMENT_PROOF') {

            const hasImage =
                !!message.message?.imageMessage ||
                !!message.message?.documentMessage;

            if (
                lower === 'paid' ||
                hasImage
            ) {

                customer.step = 'ADDRESS';

                await notifyOwner(
                    sock,
                    `💳 PAYMENT NOTIFICATION\n\nCustomer: ${chat}\nAmount: ${money(customer.total)}\nPayment: Bank Transfer\n\nPayment marked as submitted. Please verify the transfer.`
                );

                await sendMessage(
                    sock,
                    chat,
                    `
✅ Payment information received!

Please send your full delivery address.

Note: Your bank transfer will be verified by our team.
`
                );

                return;

            }

            await sendMessage(
                sock,
                chat,
                'Please send your payment screenshot or reply PAID after making the transfer.'
            );

            return;

        }

        // DELIVERY ADDRESS

        if (customer.step === 'ADDRESS') {

            if (input.length < 5) {

                await sendMessage(
                    sock,
                    chat,
                    'Please provide a complete delivery address.'
                );

                return;

            }

            customer.address = input;

            const orderID = createID('WB07-');

            const orderDetails = `
🎉 ORDER RECEIVED SUCCESSFULLY!

Order ID: ${orderID}

━━━━━━━━━━━━━━━━

${formatCart(customer.cart)}

Total: ${money(customer.total)}

Payment: ${customer.payment}

Delivery Address:
${customer.address}

━━━━━━━━━━━━━━━━

⏳ Your order will reach you in ${SETTINGS.DELIVERY_TIME}.

Thank you for choosing ${SETTINGS.BUSINESS_NAME}! ❤️

For assistance: ${SETTINGS.PHONE}
`;

            await sendMessage(
                sock,
                chat,
                orderDetails
            );

            await notifyOwner(
                sock,
                `
🔔 NEW CUSTOMER ORDER

Order ID: ${orderID}

Customer: ${chat}

${formatCart(customer.cart)}

Total: ${money(customer.total)}

Payment: ${customer.payment}

Address:
${customer.address}

Please attend to this order.
`
            );

            resetCustomer(chat);

            return;

        }

        // BOOKING SERVICE

        if (customer.step === 'BOOKING_SERVICE') {

            const number = parseInt(input);

            if (
                !number ||
                number < 1 ||
                number > SETTINGS.SERVICES.length
            ) {

                await sendMessage(
                    sock,
                    chat,
                    bookingMenu()
                );

                return;

            }

            customer.bookingService = SETTINGS.SERVICES[number - 1].name;

            customer.step = 'BOOKING_DATE';

            await sendMessage(
                sock,
                chat,
                '📅 Please enter your preferred booking date and time.\n\nExample: 15 January 2027, 2:00 PM'
            );

            return;

        }

        // BOOKING DATE

        if (customer.step === 'BOOKING_DATE') {

            customer.bookingDate = input;

            customer.step = 'BOOKING_NAME';

            await sendMessage(
                sock,
                chat,
                'Please enter your full name.'
            );

            return;

        }

        // BOOKING NAME

        if (customer.step === 'BOOKING_NAME') {

            customer.name = input;

            const bookingID = createID('BOOK07-');

            await sendMessage(
                sock,
                chat,
                `
🎉 BOOKING REQUEST RECEIVED!

Booking ID: ${bookingID}

Name: ${customer.name}

Service: ${customer.bookingService}

Date & Time: ${customer.bookingDate}

Our team will contact you to confirm your appointment.

Thank you for choosing ${SETTINGS.BUSINESS_NAME}!
`
            );

            await notifyOwner(
                sock,
                `
📅 NEW BOOKING REQUEST

Booking ID: ${bookingID}

Name: ${customer.name}

Service: ${customer.bookingService}

Date: ${customer.bookingDate}

Customer: ${chat}
`
            );

            resetCustomer(chat);

            return;

        }

        // FALLBACK

        await sendMessage(
            sock,
            chat,
            'Sorry, I did not understand that. Please follow the instructions above or reply 0 to cancel.'
        );

    } catch (error) {

        console.error('MESSAGE HANDLER ERROR:', error);

        await sendMessage(
            sock,
            chat,
            'Sorry, something went wrong. Please try again.'
        );

    }

}

// ======================================================
// WHATSAPP CONNECTION
// ======================================================

async function startBot() {

    try {

        const {
            state,
            saveCreds
        } = await useMultiFileAuthState(SESSION_FOLDER);

        const {
            version
        } = await fetchLatestBaileysVersion();

        const sock = makeWASocket({

            version,

            auth: state,

            printQRInTerminal: false,

            browser: Browsers.ubuntu('Chrome'),

            logger: pino({
                level: 'silent'
            })

        });

        let pairingRequested = false;

        sock.ev.on('creds.update', saveCreds);

        // ==================================================
        // CONNECTION EVENTS
        // ==================================================

        sock.ev.on('connection.update', async update => {

            const {
                connection,
                lastDisconnect,
                qr
            } = update;

            // QR CODE / PAIRING

            if (qr && !state.creds.registered) {

                const qrURL =
                    'https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=' +
                    encodeURIComponent(qr);

                console.log('\n================================');
                console.log('WHATSAPP QR LINK:');
                console.log(qrURL);
                console.log('================================\n');

                qrcode.generate(qr, {
                    small: true
                });

                if (!pairingRequested) {

                    pairingRequested = true;

                    setTimeout(async () => {

                        try {

                            if (state.creds.registered) return;

                            const number = normalizeNumber(
                                SETTINGS.BOT_NUMBER
                            );

                            const code = await sock.requestPairingCode(
                                number
                            );

                            console.log('\n================================');
                            console.log('PAIRING CODE:', code);
                            console.log('================================\n');

                        } catch (error) {

                            console.error(
                                'PAIRING ERROR:',
                                error.message
                            );

                        }

                    }, 1000);

                }

            }

            // CONNECTED

            if (connection === 'open') {

                reconnecting = false;

                console.log('\n================================');
                console.log('✅ W-BOT07 IS LIVE!');
                console.log('Business:', SETTINGS.BUSINESS_NAME);
                console.log('WhatsApp connected successfully.');
                console.log('================================\n');

            }

            // DISCONNECTED

            if (connection === 'close') {

                const status =
                    lastDisconnect?.error?.output?.statusCode;

                console.log(
                    'Connection closed:',
                    status
                );

                if (status === DisconnectReason.loggedOut) {

                    console.log(
                        'Logged out. Removing old session.'
                    );

                    fs.rmSync(SESSION_FOLDER, {
                        recursive: true,
                        force: true
                    });

                    customers.clear();

                    reconnecting = false;

                    startBot();

                } else if (!reconnecting) {

                    reconnecting = true;

                    console.log(
                        'Reconnecting in 4 seconds...'
                    );

                    setTimeout(() => {

                        reconnecting = false;

                        startBot();

                    }, 4000);

                }

            }

        });

        // ==================================================
        // INCOMING MESSAGES
        // ==================================================

        sock.ev.on('messages.upsert', async event => {

            if (event.type !== 'notify') return;

            for (const msg of event.messages) {

                try {

                    if (!msg.message) continue;

                    if (msg.key.fromMe) continue;

                    const jid = msg.key.remoteJid;

                    if (!jid) continue;

                    // Ignore groups

                    if (jid.endsWith('@g.us')) continue;

                    // Ignore status

                    if (jid === 'status@broadcast') continue;

                    // Ignore newsletters

                    if (jid.endsWith('@newsletter')) continue;

                    // Ignore broadcasts

                    if (jid.endsWith('@broadcast')) continue;

                    // Duplicate protection

                    const messageID = msg.key.id;

                    if (!messageID) continue;

                    if (processedMessages.has(messageID)) continue;

                    processedMessages.add(messageID);

                    if (processedMessages.size > 5000) {

                        processedMessages.clear();

                    }

                    const chat =
                        msg.key.remoteJidAlt || jid;

                    const message = msg.message;

                    let text = '';

                    if (message.conversation) {

                        text = message.conversation;

                    } else if (message.extendedTextMessage) {

                        text = message.extendedTextMessage.text;

                    } else if (message.imageMessage) {

                        text = message.imageMessage.caption || '';

                    } else if (message.documentMessage) {

                        text = message.documentMessage.caption || '';

                    } else if (message.videoMessage) {

                        text = message.videoMessage.caption || '';

                    }

                    if (!text && !message.imageMessage && !message.documentMessage) {

                        continue;

                    }

                    await handleMessage(
                        sock,
                        chat,
                        text,
                        msg
                    );

                } catch (error) {

                    console.error(
                        'INCOMING MESSAGE ERROR:',
                        error.message
                    );

                }

            }

        });

    } catch (error) {

        console.error('BOT START ERROR:', error);

        setTimeout(startBot, 4000);

    }

}

// ======================================================
// START APPLICATION
// ======================================================

console.log('Starting W-BOT07...');

startBot();
