const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');

const app = express();
const PORT = process.env.PORT || 4000; 

// ==========================================
// SHARED CONFIG & HELPERS
// ==========================================

// Dynamic Headers to bypass bot protection properly for each domain
const getHeaders = (refererUrl) => ({
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'accept-language': 'en-GB,en-US;q=0.9,en;q=0.8,hi;q=0.7',
    'cache-control': 'max-age=0',
    'priority': 'u=0, i',
    'referer': refererUrl, 
    'sec-ch-ua': '"Not:A-Brand";v="99", "Google Chrome";v="145", "Chromium";v="145"',
    'sec-ch-ua-mobile': '?1',
    'sec-ch-ua-platform': '"Android"',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'same-origin',
    'upgrade-insecure-requests': '1',
    'user-agent': 'Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36'
});

// Utility to clean messy whitespace and newlines
const superClean = (str) => {
    if (!str) return "";
    return str.replace(/\s\s+/g, " ").replace(/\n/g, "").trim();
};


// ==========================================
// 1. GHACKS SCRAPERS
// ==========================================

async function scrapeGhacksNews() {
    const url = 'https://www.ghacks.net/';
    try {
        const response = await axios.get(url, { headers: getHeaders(url) });
        const $ = cheerio.load(response.data);
        const articlesMap = new Map();

        $('article').each((index, element) => {
            const el = $(element);
            const titleElement = el.find('h3 a');
            const title = titleElement.text().trim();
            const link = titleElement.attr('href');
            const date = el.find('time').text().trim() || 'Unknown';
            const excerpt = el.find('p').not('.home-intro-post-meta').first().text().trim() || 'No summary available.';
            const imageUrl = el.find('img.wp-post-image').attr('src') || null;

            if (title && link && !articlesMap.has(link)) {
                const articlePath = link.replace('https://www.ghacks.net/', '');
                articlesMap.set(link, { title, date, excerpt, imageUrl, url: link, path: articlePath });
            }
        });

        return Array.from(articlesMap.values());
    } catch (error) {
        console.error('Ghacks Homepage Error:', error.response ? error.response.status : error.message);
        throw new Error('Failed to scrape Ghacks homepage');
    }
}

async function scrapeGhacksArticle(articleUrl) {
    try {
        const response = await axios.get(articleUrl, { headers: getHeaders('https://www.ghacks.net/') });
        const $ = cheerio.load(response.data);

        const title = $('h1').first().text().trim() || 'No Title Found';
        const author = $('.post-subtitle-meta_left_author').text().trim() || 'Unknown Author';
        const date = $('time').first().text().trim() || 'Unknown Date';
        const category = $('.post-subtitle-meta_right_categories').text().trim() || 'Uncategorized';
        const imageUrl = $('.featured-image img').attr('src') || $('article img').first().attr('src') || null;

        let contentContainer = $('.user-content');
        if (contentContainer.length === 0) contentContainer = $('.entry-content'); 
        contentContainer.find('.google-preferred-source-badge').remove();
        
        const contentTextArray = [];
        contentContainer.children('p, h2, h3, ul, ol').each((i, el) => {
            const text = $(el).text().trim();
            if (text) contentTextArray.push(text);
        });

        return { title, author, date, category, imageUrl, paragraphs: contentTextArray, sourceUrl: articleUrl };
    } catch (error) {
        console.error(`Ghacks Article Error:`, error.response ? error.response.status : error.message);
        throw new Error('Failed to scrape the Ghacks article content.');
    }
}


// ==========================================
// 2. TECHCRUNCH SCRAPERS
// ==========================================

async function scrapeTechCrunchLatest(page) {
    const url = page > 1 ? `https://techcrunch.com/latest/page/${page}/` : 'https://techcrunch.com/latest/';

    try {
        const response = await axios.get(url, { headers: getHeaders('https://techcrunch.com/') });
        const $ = cheerio.load(response.data);
        const articles = [];

        $('li.wp-block-post').each((index, element) => {
            const el = $(element);
            const titleElement = el.find('a.loop-card__title-link');
            const title = titleElement.text().trim();
            const link = titleElement.attr('href');
            const author = el.find('a.loop-card__author').text().trim() || 'TechCrunch Staff';
            const date = el.find('time.loop-card__time').text().trim() || 'Unknown Date';
            const category = el.find('.loop-card__cat').first().text().trim() || 'News';
            const imageUrl = el.find('img.wp-post-image').attr('src') || null;

            if (title && link) {
                const articlePath = link.replace('https://techcrunch.com/', '');
                articles.push({ title, author, date, category, imageUrl, url: link, path: articlePath });
            }
        });

        const hasNextPage = $('a.wp-block-query-pagination-next').length > 0;
        return { articles, hasNextPage, sourceUrl: url };
    } catch (error) {
        console.error(`TechCrunch Latest Error:`, error.response ? error.response.status : error.message);
        throw new Error(`Failed to scrape TechCrunch for page ${page}`);
    }
}

async function scrapeTechCrunchArticle(articleUrl) {
    try {
        const response = await axios.get(articleUrl, { headers: getHeaders('https://techcrunch.com/') });
        const $ = cheerio.load(response.data);

        const title = $('h1.wp-block-post-title').first().text().trim() || 'No Title Found';
        const author = $('.post-authors-list__author').first().text().trim() || 'TechCrunch Staff';
        const date = $('.wp-block-post-date time').first().text().trim() || 'Unknown Date';
        const category = $('.wp-block-tenup-post-primary-term').first().text().trim() || 'News';
        const imageUrl = $('.wp-block-post-featured-image img').attr('src') || null;

        const contentContainer = $('.entry-content');
        contentContainer.find('.ad-unit, .wp-block-tc-ads-ad-slot').remove();
        
        const contentTextArray = [];
        contentContainer.children('p, h2, h3, ul, ol').each((i, el) => {
            const text = $(el).text().trim();
            if (text && text.length > 2) {
                contentTextArray.push(text);
            }
        });

        return { title, author, date, category, imageUrl, paragraphs: contentTextArray, sourceUrl: articleUrl };
    } catch (error) {
        console.error(`TechCrunch Article Error:`, error.response ? error.response.status : error.message);
        throw new Error('Failed to scrape the TechCrunch article content.');
    }
}


// ==========================================
// 3. INFOQ SCRAPERS
// ==========================================

async function scrapeInfoQNews(offset = "") {
    const url = offset ? `https://www.infoq.com/news/${offset}/` : `https://www.infoq.com/news/`;
    const headers = { "user-agent": "Mozilla/5.0" }; 
  
    try {
        const { data } = await axios.get(url, { headers });
        const $ = cheerio.load(data);
        const newsItems = [];
  
        $(".cards > li[data-id]").each((index, element) => {
            const $el = $(element);
            const titleAnchor = $el.find(".card__title a");
            const title = superClean(titleAnchor.text());
    
            if (title) {
                newsItems.push({
                    id: $el.attr("data-id"),
                    title,
                    link: "https://www.infoq.com" + titleAnchor.attr("href"),
                    excerpt: superClean($el.find(".card__excerpt").text()),
                    topic: superClean($el.find(".card__topics a").first().text() || $el.find(".topics a").first().text()),
                    author: superClean($el.find(".card__authors a").first().text() || $el.find(".authors a").first().text()),
                    date: superClean($el.find(".card__date span").text() || $el.find(".date").text()),
                    internalPath: $el.attr("data-path") || "",
                });
            }
        });
        return newsItems;
    } catch (error) {
        console.error(`InfoQ List Error:`, error.response ? error.response.status : error.message);
        throw new Error(`Failed to scrape InfoQ news: ${error.message}`);
    }
}

async function scrapeInfoQArticle(path) {
    let cleanPath = path.trim();
    if (!cleanPath.startsWith("/")) cleanPath = "/" + cleanPath;
    if (!cleanPath.endsWith("/")) cleanPath += "/";
  
    const url = `https://www.infoq.com${cleanPath}`;
    const headers = { "user-agent": "Mozilla/5.0" };
  
    try {
        const { data } = await axios.get(url, { headers });
        const $ = cheerio.load(data);
  
        const title = superClean($(".article__heading .heading").text());
        const imageUrl = $('meta[property="og:image"]').attr("content") || "";
  
        const contentClone = $(".article__data").clone();
        contentClone.find("script, style, .author-section-full, .widget, .notice").remove();
  
        const paragraphs = [];
        $(".article__data > p, .article__data > blockquote p").each((i, el) => {
            const pText = superClean($(el).text());
            if (pText) paragraphs.push(pText);
        });
  
        return {
            title,
            imageUrl,
            fullDescription: superClean(contentClone.text()),
            paragraphs,
            sourceUrl: url
        };
    } catch (error) {
        console.error(`InfoQ Article Error:`, error.response ? error.response.status : error.message);
        throw new Error(`Failed to scrape InfoQ article: ${error.message}`);
    }
}


// ==========================================
// 4. API ENDPOINTS
// ==========================================

// --- GHACKS ROUTES ---

app.get('/api/news', async (req, res) => {
    try {
        const articles = await scrapeGhacksNews();
        res.status(200).json({ success: true, source: "ghacks.net", count: articles.length, data: articles });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/article', async (req, res) => {
    const articlePath = req.query.path;
    if (!articlePath) return res.status(400).json({ success: false, message: "Missing 'path' parameter." });

    const cleanPath = articlePath.replace(/^\/+/, ''); 
    const articleUrl = `https://www.ghacks.net/${cleanPath}`;

    try {
        const articleData = await scrapeGhacksArticle(articleUrl);
        res.status(200).json({ success: true, data: articleData });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});


// --- TECHCRUNCH ROUTES ---

app.get('/api/tc/latest', async (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    try {
        const data = await scrapeTechCrunchLatest(page);
        res.status(200).json({
            success: true, source: "techcrunch.com", metadata: { currentPage: page, resultsCount: data.articles.length, hasNextPage: data.hasNextPage, sourceUrl: data.sourceUrl }, data: data.articles
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/tc/article', async (req, res) => {
    const articlePath = req.query.path;
    if (!articlePath) return res.status(400).json({ success: false, message: "Missing 'path' parameter." });

    const cleanPath = articlePath.replace(/^\/+/, ''); 
    const articleUrl = `https://techcrunch.com/${cleanPath}`;

    try {
        const articleData = await scrapeTechCrunchArticle(articleUrl);
        res.status(200).json({ success: true, data: articleData });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});


// --- INFOQ ROUTES ---

app.get("/api/infoq/news", async (req, res) => {
    const offset = req.query.offset || ""; 
  
    try {
        const data = await scrapeInfoQNews(offset);
        res.json({
            success: true,
            source: "infoq.com",
            query_offset: offset || "0",
            count: data.length,
            data: data,
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get("/api/infoq/article", async (req, res) => {
    const articlePath = req.query.path;
  
    if (!articlePath) {
        return res.status(400).json({
            success: false,
            message: "Missing 'path' parameter. Example: /api/infoq/article?path=/news/2026/03/example",
        });
    }
  
    try {
        const details = await scrapeInfoQArticle(articlePath);
        res.json({
            success: true,
            source: "infoq.com",
            query_path: articlePath,
            data: details,
        });
    } catch (err) {
        res.status(404).json({ success: false, error: err.message });
    }
});


// --- Start Server ---
app.listen(PORT, () => {
    console.log(`\x1b[32m🚀 Multi-Site News API is running on http://localhost:${PORT}\x1b[0m`);
    console.log(`\n--- GHACKS ENDPOINTS ---`);
    console.log(`📌 Homepage:     http://localhost:${PORT}/api/news`);
    console.log(`📌 Article:      http://localhost:${PORT}/api/article?path=...`);
    
    console.log(`\n--- TECHCRUNCH ENDPOINTS ---`);
    console.log(`📌 Latest (Pg1): http://localhost:${PORT}/api/tc/latest`);
    console.log(`📌 Article:      http://localhost:${PORT}/api/tc/article?path=...`);

    console.log(`\n--- INFOQ ENDPOINTS ---`);
    console.log(`📌 News List:    http://localhost:${PORT}/api/infoq/news?offset=15`);
    console.log(`📌 Article:      http://localhost:${PORT}/api/infoq/article?path=...`);
});