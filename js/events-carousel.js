(function () {
    const CSV_URL =
        "https://docs.google.com/spreadsheets/d/e/2PACX-1vSSz4SoJXhvWj9stUKHxfAjgkRH4lOAgQz0iJaghwFPJqw87Fg8T1YGkUvl3zmBTHW8dig5aidpFsN7/pub?gid=0&single=true&output=csv";

    const MESSAGES = {
        jp: { empty: "現在、予定されているイベントはありません。", error: "イベント情報を読み込めませんでした。", instagram: "Instagramで見る", form: "参加フォーム", inperson: "対面", online: "オンライン" },
        en: { empty: "No upcoming events at the moment.", error: "Could not load event information.", instagram: "View on Instagram", form: "Sign-up form", inperson: "In-person", online: "Online" }
    };

    // 参加フォームボタン用のアイコン（画像ファイル不要）
    const FORM_ICON =
        '<svg class="upcoming-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>';

    let events = [];
    let status = "loading"; // loading | ok | error
    let revealed = false;   // カードのフェードインが済んだか

    function getLang() {
        return localStorage.getItem("preferredLanguage") === "en" ? "en" : "jp";
    }

    /* ---------- CSV parser (handles quotes, commas, line breaks) ---------- */
    function parseCSV(text) {
        const rows = [];
        let row = [], field = "", inQuotes = false;

        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (inQuotes) {
                if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
                else if (c === '"') { inQuotes = false; }
                else { field += c; }
            } else if (c === '"') {
                inQuotes = true;
            } else if (c === ",") {
                row.push(field); field = "";
            } else if (c === "\n" || c === "\r") {
                if (c === "\r" && text[i + 1] === "\n") i++;
                row.push(field); field = "";
                rows.push(row); row = [];
            } else {
                field += c;
            }
        }
        if (field !== "" || row.length) { row.push(field); rows.push(row); }
        return rows.filter(r => r.some(cell => cell.trim() !== ""));
    }

    function normalizeKey(key) {
        return key.replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function parseDate(str) {
        const m = String(str).trim().match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
        if (!m) return null;
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }

    // "対面" / "online" などの表記ゆれを inperson / online / その他 に分類
    function parseFormat(str) {
        const s = String(str).trim().toLowerCase().replace(/[\s\-_]/g, "");
        if (!s) return "";
        if (/対面|inperson|offline|faceface|onsite/.test(s)) return "inperson";
        if (/オンライン|online|zoom|remote/.test(s)) return "online";
        return "";
    }

    function toEvents(csvText) {
        const rows = parseCSV(csvText);
        if (rows.length < 2) return [];

        const keys = rows[0].map(normalizeKey);

        // 今日の0時。これより前の日付のイベントは表示しない
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        return rows.slice(1)
            .map(function (cells) {
                const obj = {};
                keys.forEach(function (k, i) { obj[k] = (cells[i] || "").trim(); });
                return {
                    date: parseDate(obj.date),
                    titleJp: obj.titlejp,
                    titleEn: obj.titleen,
                    descJp: obj.descjp || obj.descriptionjp || "",
                    descEn: obj.descen || obj.descriptionen || "",
                    link: obj.instagramlink || obj.instagram || "",
                    formLink: obj.formlink || obj.form || "",
                    image: obj.image || "",
                    format: parseFormat(obj.format || obj.type || ""),
                    locationJp: obj.locationjp || obj.placejp || "",
                    locationEn: obj.locationen || obj.placeen || ""
                };
            })
            .filter(function (e) { return e.date && e.date >= today && (e.titleJp || e.titleEn); })
            .sort(function (a, b) { return a.date - b.date; });
    }

    /* ---------- Rendering ---------- */
    function escapeHTML(str) {
        return String(str).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function formatDate(date, lang) {
        if (lang === "jp") {
            return date.getFullYear() + "年" + (date.getMonth() + 1) + "月" + date.getDate() + "日";
        }
        return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    }

    /* ---------- Loading skeleton ---------- */
    function skeletonHTML(count) {
        let html = "";
        for (let i = 0; i < count; i++) {
            html +=
                '<article class="upcoming-card skeleton-card is-visible" aria-hidden="true">' +
                '<div class="upcoming-card-media"><div class="upcoming-card-noimage skeleton-block"></div></div>' +
                '<div class="upcoming-card-body">' +
                '<span class="skeleton-block skeleton-line skeleton-title"></span>' +
                '<span class="skeleton-block skeleton-line skeleton-date"></span>' +
                '<span class="skeleton-block skeleton-line"></span>' +
                '<span class="skeleton-block skeleton-line skeleton-short"></span>' +
                '<span class="skeleton-block skeleton-button"></span>' +
                "</div></article>";
        }
        return html;
    }

    function render() {
        const track = document.getElementById("upcoming-events-track");
        if (!track) return;

        const lang = getLang();
        const msg = MESSAGES[lang];

        // 読み込み中：カードの形をした枠を表示
        if (status === "loading") {
            track.setAttribute("aria-busy", "true");
            track.innerHTML = skeletonHTML(3);
            updateArrows();
            return;
        }

        track.removeAttribute("aria-busy");

        // 読み込み失敗・イベントなし：メッセージを表示
        if (status !== "ok" || events.length === 0) {
            const text = status === "error" ? msg.error : msg.empty;
            track.innerHTML = '<p class="carousel-message">' + escapeHTML(text) + "</p>";
            updateArrows();
            return;
        }

        track.innerHTML = events.map(function (e) {
            const title = lang === "jp" ? (e.titleJp || e.titleEn) : (e.titleEn || e.titleJp);
            const desc = lang === "jp" ? (e.descJp || e.descEn) : (e.descEn || e.descJp);
            const location = lang === "jp" ? (e.locationJp || e.locationEn) : (e.locationEn || e.locationJp);
            const hasLink = /^https?:\/\//i.test(e.link);
            const hasForm = /^https?:\/\//i.test(e.formLink);

            // カード下部のボタン（URLがあるものだけ表示）
            const formButton = hasForm
                ? '<a class="upcoming-link" href="' + escapeHTML(e.formLink) + '" target="_blank" rel="noopener">' +
                FORM_ICON + "<span>" + escapeHTML(msg.form) + "</span></a>"
                : "";
            const instagramButton = hasLink
                ? '<a class="upcoming-link" href="' + escapeHTML(e.link) + '" target="_blank" rel="noopener">' +
                '<img class="upcoming-link-icon" src="images/Instagram_Glyph_White.png" alt="">' +
                "<span>" + escapeHTML(msg.instagram) + "</span></a>"
                : "";
            const actions = (formButton || instagramButton)
                ? '<div class="upcoming-actions">' + formButton + instagramButton + "</div>"
                : "";

            // 日付の下の行：対面/オンラインのバッジ + （対面のときだけ）場所
            const badge = e.format
                ? '<span class="upcoming-badge badge-' + e.format + '">' + escapeHTML(msg[e.format]) + "</span>"
                : "";
            const place = (e.format === "inperson" && location)
                ? '<span class="upcoming-location">' + escapeHTML(location) + "</span>"
                : "";
            const meta = (badge || place)
                ? '<div class="upcoming-meta">' + badge + place + "</div>"
                : "";
            return (
                '<article class="upcoming-card' + (revealed ? " is-visible" : "") + '">' +
                '<div class="upcoming-card-media">' +
                (e.image
                    ? '<img src="' + escapeHTML(e.image) + '" alt="' + escapeHTML(title) + '" loading="lazy">'
                    : '<div class="upcoming-card-noimage"></div>') +
                "</div>" +
                '<div class="upcoming-card-body">' +
                "<h3>" + escapeHTML(title) + "</h3>" +
                '<p class="upcoming-date">' + escapeHTML(formatDate(e.date, lang)) + "</p>" +
                meta +
                (desc ? "<p>" + escapeHTML(desc) + "</p>" : "") +
                actions +
                "</div></article>"
            );
        }).join("");

        if (!revealed) {
            observeReveal(track);
        }

        track.scrollLeft = 0;
        updateArrows();
    }

    /* ---------- Fade-in (カードが画面に入ったら左から順に表示) ---------- */
    let revealObserver = null;

    function observeReveal(track) {
        if (revealObserver) revealObserver.disconnect();

        revealObserver = new IntersectionObserver(function (entries) {
            if (!entries.some(function (en) { return en.isIntersecting; })) return;

            revealed = true;
            revealObserver.disconnect();

            track.querySelectorAll(".upcoming-card").forEach(function (card, i) {
                card.style.transitionDelay = (i * 0.15) + "s";
                card.classList.add("is-visible");
            });
        }, { threshold: 0.2 });

        revealObserver.observe(track);
    }

    /* ---------- Arrows ---------- */
    function updateArrows() {
        const track = document.getElementById("upcoming-events-track");
        const prev = document.querySelector(".carousel-prev");
        const next = document.querySelector(".carousel-next");
        if (!track || !prev || !next) return;

        if (status === "loading") {
            prev.hidden = next.hidden = true;
            return;
        }
        const maxScroll = track.scrollWidth - track.clientWidth;
        prev.disabled = track.scrollLeft <= 2;
        next.disabled = track.scrollLeft >= maxScroll - 2;
        prev.hidden = next.hidden = maxScroll <= 2;
    }

    function setupArrows() {
        const track = document.getElementById("upcoming-events-track");
        const prev = document.querySelector(".carousel-prev");
        const next = document.querySelector(".carousel-next");
        if (!track || !prev || !next) return;

        function step() {
            const card = track.querySelector(".upcoming-card");
            return card ? card.getBoundingClientRect().width + 16 : track.clientWidth;
        }

        prev.addEventListener("click", function () { track.scrollBy({ left: -step(), behavior: "smooth" }); });
        next.addEventListener("click", function () { track.scrollBy({ left: step(), behavior: "smooth" }); });
        track.addEventListener("scroll", updateArrows, { passive: true });
        window.addEventListener("resize", updateArrows);
    }

    /* ---------- Init ---------- */
    //
    document.addEventListener("DOMContentLoaded", function () {
        if (!document.getElementById("upcoming-events-track")) return;

        setupArrows();
        render();

        document.addEventListener("languagechange", render);

        fetch(CSV_URL)
            .then(function (res) {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.text();
            })
            .then(function (text) {
                events = toEvents(text);
                status = "ok";
                render();
            })
            .catch(function (err) {
                console.error(err);
                status = "error";
                render();
            });
    });
})();