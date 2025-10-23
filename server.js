const express = require('express');
const session = require('express-session');
const fs = require('fs').promises;
const { parse } = require('csv-parse/sync');
const createCsvWriter = require('csv-writer').createObjectCsvWriter;
const { v4: uuidv4 } = require('uuid');

const app = express();
const port = 3000;

const requestIds = new Set();
app.use((req, res, next) => {
    const requestId = req.headers['x-request-id'] || uuidv4();
    if (requestIds.has(requestId)) {
        return res.status(409).json({ error: 'Duplicate request detected.' });
    }
    requestIds.add(requestId);
    res.setHeader('X-Request-ID', requestId);
    const timeoutId = setTimeout(() => {
        requestIds.delete(requestId);
    }, 30000);
    res.on('finish', () => clearTimeout(timeoutId));
    next();
});

app.use(express.static('public'));
app.use(express.static('views'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
    secret: 'laundry-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: false,
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000
    }
}));

// Data Structures:
// User: Class to represent a user with properties like id, name, password, phone, and email.
class User {
    constructor(id, name, password, phone, email) {
        this.id = id;
        this.name = name;
        this.password = password;
        this.phone = phone;
        this.email = email;
    }
}

// UserNode: Class for nodes in the Binary Search Tree (BST). Each node holds a User object.
// The BST is used to store and efficiently search for users by their ID.
class UserNode {
    constructor(user) {
        this.data = user; // Stores an instance of the User class
        this.left = null; // Pointer to the left child in the BST
        this.right = null; // Pointer to the right child in the BST
    }
}

// Order: Class to represent a laundry order with properties like id, user, cloth type,
// wash type, quantity, price, and timestamp. It also includes a 'next' pointer
// for use in linked list structures (Queue and Stack).
class Order {
    constructor(id, user, cloth, wash_type, qty, price, timestamp) {
        this.id = id;
        this.user = user;
        this.cloth = cloth;
        this.wash_type = wash_type;
        this.qty = qty;
        this.price = price;
        this.timestamp = timestamp;
        this.next = null; // Used for linking orders in the queue and stack
    }
}

// Global variables to hold the root of the user BST, the order queue, and the past orders stack.
let userRoot = null; // Root of the Binary Search Tree for managing users. Allows for O(log n) average search time.
let orderQueue = { front: null, rear: null }; // A Queue (FIFO) to manage active laundry orders. New orders are added to the rear, processed from the front.
let pastOrders = { top: null }; // A Stack (LIFO) to store all orders (including historical ones) for quick access to the most recent.
let orderCounter = 0; // A simple counter to generate unique IDs for new orders.

function insertUser(root, user) {
    if (!root) {
        return new UserNode(user);
    }
    const userId = String(user.id);
    const rootId = String(root.data.id);
    if (userId < rootId) {
        root.left = insertUser(root.left, user);
    } else if (userId > rootId) {
        root.right = insertUser(root.right, user);
    }
    return root;
}

function searchUser(root, id) { // This function RETRIEVES a user node from the BST
    if (!root) {
        return null;
    }
    const searchId = String(id);
    const rootId = String(root.data.id);
    if (searchId === rootId) {
        return root; // User node RETRIEVED
    }
    if (searchId < rootId) {
        return searchUser(root.left, id); // Traversing BST to RETRIEVE
    }
    return searchUser(root.right, id); // Traversing BST to RETRIEVE
}

function inOrderUsers(root, result = []) { // This function RETRIEVES all users from BST in sorted order
    if (root) {
        inOrderUsers(root.left, result); // Traversing BST to RETRIEVE
        result.push({ // User data RETRIEVED
            id: root.data.id,
            name: root.data.name,
            phone: root.data.phone,
            email: root.data.email
        });
        inOrderUsers(root.right, result); // Traversing BST to RETRIEVE
    }
    return result;
}

function enqueue(order) {
    const newOrderNode = new Order(order.id, order.user, order.cloth, order.wash_type, order.qty, order.price, order.timestamp);
    if (!orderQueue.rear) {
        orderQueue.front = orderQueue.rear = newOrderNode;
    } else {
        orderQueue.rear.next = newOrderNode;
        orderQueue.rear = newOrderNode;
    }
}

function pushPastOrder(order) {
    const newOrderNode = new Order(order.id, order.user, order.cloth, order.wash_type, order.qty, order.price, order.timestamp);
    newOrderNode.next = pastOrders.top;
    pastOrders.top = newOrderNode;
}

function validateStudentId(id) {
    return id && id.length === 7 && ['2410', '2310', '2210', '2110'].some(p => id.startsWith(p)) && /^\d+$/.test(id);
}

function validatePhone(phone) {
    return phone && phone.length === 10 && /^\d+$/.test(phone);
}

function validateEmail(email) {
    return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const USERS_FILE_PATH = 'data/users.csv';
const ORDERS_FILE_PATH = 'data/orders.csv';

async function loadUsers() {
    try {
        await fs.access(USERS_FILE_PATH);
        const data = await fs.readFile(USERS_FILE_PATH, 'utf8');
        if (!data.trim()) {
            userRoot = null;
            return;
        }
        const records = parse(data, { columns: true, skip_empty_lines: true });
        userRoot = null;
        const seenIds = new Set();
        for (const r of records) {
            const trimmedId = r.id ? String(r.id).trim() : '';
            if (!trimmedId || !validateStudentId(trimmedId) || seenIds.has(trimmedId)) {
                continue;
            }
            const user = new User(
                trimmedId,
                r.name ? r.name.trim() : 'N/A',
                r.password || '',
                r.phone ? r.phone.trim() : '',
                r.email ? r.email.trim() : ''
            );
            userRoot = insertUser(userRoot, user);
            seenIds.add(trimmedId);
        }
    } catch (error) {
        if (error.code !== 'ENOENT') {
            console.error('Error loading users.csv:', error.message);
        }
        userRoot = null;
    }
}

async function saveUsers() {
    if (!userRoot) {
        try {
             const writer = createCsvWriter({
                path: USERS_FILE_PATH,
                header: [
                    { id: 'id', title: 'ID' },
                    { id: 'name', title: 'NAME' },
                    { id: 'password', title: 'PASSWORD' },
                    { id: 'phone', title: 'PHONE' },
                    { id: 'email', title: 'EMAIL' }
                ]
            });
            await writer.writeRecords([]);
        } catch (error) {
            console.error(`Error preparing empty users file:`, error);
        }
        return;
    }
    // RETRIEVING all users from BST (via inOrderUsers) to prepare for saving
    // RETRIEVING specific user full data from BST (via searchUser) for each user in the list
    const usersToSave = inOrderUsers(userRoot).map(uNode => {
        const userNodeInTree = searchUser(userRoot, uNode.id);
        if (userNodeInTree && userNodeInTree.data) {
            const fullUser = userNodeInTree.data; // User data RETRIEVED from BST node
            return {
                id: fullUser.id,
                name: fullUser.name,
                password: fullUser.password,
                phone: fullUser.phone,
                email: fullUser.email
            };
        }
        return null;
    }).filter(user => user !== null);


    const writer = createCsvWriter({
        path: USERS_FILE_PATH,
        header: [
            { id: 'id', title: 'ID' },
            { id: 'name', title: 'NAME' },
            { id: 'password', title: 'PASSWORD' },
            { id: 'phone', title: 'PHONE' },
            { id: 'email', title: 'EMAIL' }
        ],
    });
    try {
        await writer.writeRecords(usersToSave);
    } catch (error) {
        console.error(`Error saving all users:`, error);
    }
}


async function loadOrders() {
    try {
        await fs.access(ORDERS_FILE_PATH);
        const data = await fs.readFile(ORDERS_FILE_PATH, 'utf8');
        if (!data.trim()) {
            orderQueue = { front: null, rear: null };
            pastOrders = { top: null };
            orderCounter = 0;
            return;
        }
        const records = parse(data, { columns: true, skip_empty_lines: true });
        orderQueue = { front: null, rear: null };
        pastOrders = { top: null };
        let maxId = 0;
        const seenOrders = new Set();

        for (const r of records) {
            const trimmedUser = r.user ? String(r.user).trim() : '';
            const trimmedCloth = r.cloth ? r.cloth.trim() : '';
            const trimmedWashType = r.wash_type ? r.wash_type.trim() : '';
            const qty = parseInt(r.qty, 10) || 0;
            const price = parseFloat(r.price) || 0;
            const timestamp = r.timestamp ? parseInt(r.timestamp, 10) || Date.now() : Date.now();
            const orderIdFromFile = r.id ? parseInt(r.id, 10) : 0;

            if (!trimmedUser || !trimmedCloth || !trimmedWashType || qty < 1 || price < 0) {
                continue;
            }
            const orderKey = `${trimmedUser}-${trimmedCloth}-${trimmedWashType}-${qty}-${price}-${timestamp}`;
            if (seenOrders.has(orderKey)) {
                continue;
            }
            const currentOrderId = orderIdFromFile > 0 ? orderIdFromFile : ++orderCounter;
            if (orderIdFromFile > maxId) maxId = orderIdFromFile;

            const order = new Order(currentOrderId, trimmedUser, trimmedCloth, trimmedWashType, qty, price, timestamp);
            enqueue(order);
            pushPastOrder(order);
            seenOrders.add(orderKey);
        }
        orderCounter = Math.max(maxId, orderCounter);
    } catch (error) {
        if (error.code !== 'ENOENT') {
            console.error('Error loading orders.csv:', error.message);
        }
        orderQueue = { front: null, rear: null };
        pastOrders = { top: null };
        orderCounter = 0;
    }
}

async function saveOrder(order) {
    const writer = createCsvWriter({
        path: ORDERS_FILE_PATH,
        header: [
            { id: 'id', title: 'ID'},
            { id: 'user', title: 'USER' },
            { id: 'cloth', title: 'CLOTH' },
            { id: 'wash_type', title: 'WASH_TYPE' },
            { id: 'qty', title: 'QTY' },
            { id: 'price', title: 'PRICE' },
            { id: 'timestamp', title: 'TIMESTAMP' }
        ],
        append: true
    });
    const record = {
        id: order.id,
        user: order.user,
        cloth: order.cloth,
        wash_type: order.wash_type,
        qty: order.qty,
        price: order.price,
        timestamp: order.timestamp
    };
    try {
        await writer.writeRecords([record]);
    } catch (error) {
        console.error(`Error saving order ID ${order.id}:`, error);
        throw error;
    }
}

function ensureAuthenticated(req, res, next) {
    if (req.session.userId) {
        return next();
    }
    res.redirect('/login.html');
}

function ensureAdmin(req, res, next) {
    if (req.session.isAdmin) {
        return next();
    }
    res.redirect('/login.html');
}

app.get('/', (req, res) => res.sendFile(__dirname + '/views/index.html'));
app.get('/register.html', (req, res) => res.sendFile(__dirname + '/views/register.html'));
app.get('/login.html', (req, res) => res.sendFile(__dirname + '/views/login.html'));

app.get('/user_dashboard.html', ensureAuthenticated, (req, res) => res.sendFile(__dirname + '/views/user_dashboard.html'));
app.get('/place_order.html', ensureAuthenticated, (req, res) => res.sendFile(__dirname + '/views/place_order.html'));
app.get('/view_past_orders.html', ensureAuthenticated, (req, res) => res.sendFile(__dirname + '/views/view_past_orders.html'));
app.get('/generate_bill.html', ensureAuthenticated, (req, res) => res.sendFile(__dirname + '/views/generate_bill.html'));

app.get('/admin_dashboard.html', ensureAdmin, (req, res) => res.sendFile(__dirname + '/views/admin_dashboard.html'));
app.get('/admin_view_users.html', ensureAdmin, (req, res) => res.sendFile(__dirname + '/views/admin_view_users.html'));
app.get('/admin_view_orders.html', ensureAdmin, (req, res) => res.sendFile(__dirname + '/views/admin_view_orders.html'));

app.post('/api/register', async (req, res) => {
    const { student_id, name, password, phone, email } = req.body;
    const trimmedId = student_id ? String(student_id).trim() : '';
    const trimmedName = name ? name.trim() : '';
    const trimmedPhone = phone ? phone.trim() : '';
    const trimmedEmail = email ? email.trim() : '';

    if (!validateStudentId(trimmedId)) {
        return res.status(400).json({ error: 'Invalid Student ID. Must be 7 digits starting with 2410, 2310, 2210, or 2110.' });
    }
    // RETRIEVING user from BST to check if ID already exists
    if (searchUser(userRoot, trimmedId)) {
        return res.status(400).json({ error: 'Student ID already registered.' });
    }
    if (!trimmedName || trimmedName.length < 2) {
        return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    if (!password || password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (!validatePhone(trimmedPhone)) {
        return res.status(400).json({ error: 'Invalid phone number. Must be 10 digits.' });
    }
    if (!validateEmail(trimmedEmail)) {
        return res.status(400).json({ error: 'Invalid email address.' });
    }

    const user = new User(trimmedId, trimmedName, password, trimmedPhone, trimmedEmail);
    userRoot = insertUser(userRoot, user);
    try {
        await saveUsers();
        res.json({ message: 'Registered successfully. Please login.', redirect: '/login.html' });
    } catch (error) {
        res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});

app.post('/api/login', (req, res) => {
    const { student_id, password } = req.body;
    const trimmedId = student_id ? String(student_id).trim() : '';

    if (trimmedId === 'admin' && password === 'admin') {
        req.session.isAdmin = true;
        req.session.userId = 'admin';
        return res.json({ message: 'Admin login successful.', redirect: '/admin_dashboard.html' });
    }

    // RETRIEVING user from BST for login authentication
    const userNode = searchUser(userRoot, trimmedId);
    if (!userNode) {
        return res.status(401).json({ error: 'User not found.' });
    }
    // userNode.data contains the RETRIEVED User object
    if (userNode.data.password !== password) {
        return res.status(401).json({ error: 'Incorrect password.' });
    }

    req.session.userId = userNode.data.id;
    req.session.isAdmin = false;
    res.json({ message: 'User login successful.', redirect: '/user_dashboard.html' });
});

app.post('/api/logout', (req, res) => {
    const userId = req.session.userId;
    req.session.destroy(err => {
        if (err) {
            return res.status(500).send('Logout failed. Could not destroy session.');
        }
        res.redirect('/login.html');
    });
});

app.post('/api/place_order', ensureAuthenticated, async (req, res) => {
    const { cloth_type, wash_type, quantity } = req.body;
    const trimmedCloth = cloth_type ? cloth_type.trim() : '';
    const qtyNum = parseInt(quantity, 10);

    if (!trimmedCloth) {
        return res.status(400).json({ error: 'Cloth type is required.' });
    }
    if (!['Wash', 'Iron', 'Both'].includes(wash_type)) {
        return res.status(400).json({ error: 'Invalid wash type.' });
    }
    if (isNaN(qtyNum) || qtyNum < 1) {
        return res.status(400).json({ error: 'Quantity must be a number and at least 1.' });
    }

    const pricePerItem = wash_type === 'Wash' ? 7 : wash_type === 'Iron' ? 9 : 11;
    const timestamp = Date.now();
    const orderId = ++orderCounter;

    const order = new Order(orderId, req.session.userId, trimmedCloth, wash_type, qtyNum, pricePerItem, timestamp);

    enqueue(order);
    pushPastOrder(order);
    try {
        await saveOrder(order);
        res.json({ message: 'Order placed successfully!', redirect: '/view_past_orders.html' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to place order. Please try again.' });
    }
});

app.get('/api/past_orders', ensureAuthenticated, (req, res) => {
    const userOrders = [];
    // RETRIEVING orders for the current user by iterating through the Past Orders Stack
    let current = pastOrders.top;
    while (current) { // Iterating through the Stack
        if (current.user === req.session.userId) {
            userOrders.push({ // Data from current Stack node RETRIEVED
                id: current.id,
                cloth: current.cloth,
                wash_type: current.wash_type,
                qty: current.qty,
                price: current.price,
                total_item_price: current.qty * current.price,
                timestamp: current.timestamp
            });
        }
        current = current.next;
    }
    res.json(userOrders.sort((a, b) => b.timestamp - a.timestamp));
});

app.get('/api/generate_bill', ensureAuthenticated, (req, res) => {
    const billItems = [];
    let currentTotal = 0;
    // RETRIEVING active orders for the current user by iterating through the Order Queue
    let current = orderQueue.front;
    while (current) { // Iterating through the Queue
        if (current.user === req.session.userId) {
            const itemTotal = current.qty * current.price;
            billItems.push({ // Data from current Queue node RETRIEVED
                id: current.id,
                cloth: current.cloth,
                wash_type: current.wash_type,
                qty: current.qty,
                price: current.price,
                total: itemTotal
            });
            currentTotal += itemTotal;
        }
        current = current.next;
    }
    res.json({ items: billItems, total: currentTotal });
});

app.get('/api/admin/users', ensureAdmin, (req, res) => {
    // RETRIEVING all users from the BST for admin view
    const users = inOrderUsers(userRoot);
    res.json(users);
});

app.get('/api/admin/orders', ensureAdmin, (req, res) => {
    const allOrders = [];
    // RETRIEVING all active orders by iterating through the Order Queue for admin view
    let current = orderQueue.front;
    while (current) { // Iterating through the Queue
        allOrders.push({ // Data from current Queue node RETRIEVED
            id: current.id,
            user: current.user,
            cloth: current.cloth,
            wash_type: current.wash_type,
            qty: current.qty,
            price: current.price,
            timestamp: current.timestamp
        });
        current = current.next;
    }
    res.json(allOrders.sort((a, b) => b.timestamp - a.timestamp));
});

const server = app.listen(port, async () => {
    try {
        await fs.mkdir('data', { recursive: true });
        await Promise.all([loadUsers(), loadOrders()]);
        console.log(`Server running at http://localhost:${port}`);
        // RETRIEVING users from BST for initial count log
        console.log(`Initial Users loaded: ${inOrderUsers(userRoot) ? inOrderUsers(userRoot).length : 0}`);
        let orderCount = 0;
        // RETRIEVING orders from Queue for initial count log
        let temp = orderQueue.front;
        while(temp) {
            orderCount++;
            temp = temp.next;
        }
        console.log(`Initial Orders loaded (active queue): ${orderCount}`);

    } catch (error) {
        console.error('Failed to initialize server or load data:', error.message);
        process.exit(1);
    }
});

function gracefulShutdown() {
    server.close(() => {
        process.exit(0);
    });
    setTimeout(() => {
        process.exit(1);
    }, 5000);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);