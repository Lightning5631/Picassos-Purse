const express = require('express');
const app = express();

// Tell Express where Donovan's frontend files will live
app.set('view engine', 'ejs');
app.set('views', './src/views');

// Basic test route to ensure the server is alive
app.get('/', (req, res) => {
    res.send("Picasso's Purse Engine is running.");
});

const db = require('./src/config/db');

app.get('/test-db', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT 1 + 2 AS Solution');
        res.send(`Database connected successfully! 1 + 2 = ${rows[0].Solution}`);
    } catch (error) {
        console.error(error);
        res.status(500).send("Database connection failed: " + error.message);
    }
});

// Start the localhost server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});