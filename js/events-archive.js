(function () {
    /* ★ 過去実績シートを「ウェブに公開 → CSV」で公開したURLに差し替えてください */
    const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTw_duFOx8S9c6_Pm-0RyoNHo4gi0mSHTjkRaD0KTBd9tdlLBmOrR9fK5yIbt2HNPS-3h-xHY7BABv5/pub?gid=0&single=true&output=csv";

    const MESSAGES = {
        jp: { empty: "この年に掲載できるイベントはありません。", error: "イベント情報を読み込めませんでした。", inperson: "対面", online: "オンライン", year: function (y) { return y + "年"; }, month: function (m) { return m + "月"; } },
        en: { empty: "No events to show for this year.", error: "Could not load event information.", inperson: "In-person", online: "Online", year: function (y) { return String(y); }, month: function (m) { return MONTHS_EN[m - 1]; } }
    };
    const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    let events = [];
    let status = "loading"; // loading | ok | error
    let selectedYear = null;

    function getLang() {
        return localStorage.getItem("preferredLanguage") === "en" ? "en" : "jp";
    }

    /* ---------- CSV parser (events-carousel.js と同じ) ---------- */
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
        return rows.filter(function (r) { return r.some(function (cell) { return cell.trim() !== ""; }); });
    }

    function normalizeKey(key) {
        return key.replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function parseDate(str) {
        const m = String(str).trim().match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
        return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    }

    function parsePublish(str) {
        return /^(true|1|yes|y|○|〇|✓|✔|はい|掲載)$/i.test(String(str).trim());
    }

    function parseFormat(str) {
        const s = String(str).trim().toLowerCase().replace(/[\s\-_]/g, "");
        if (/対面|inperson|offline|onsite/.test(s)) return "inperson";
        if (/オンライン|online|zoom|remote/.test(s)) return "online";
        return "";
    }

    function toEvents(csvText) {
        const rows = parseCSV(csvText);
        if (rows.length < 2) return [];
        const keys = rows[0].map(normalizeKey);

        return rows.slice(1).map(function (cells) {
            const o = {};
            keys.forEach(function (k, i) { o[k] = (cells[i] || "").trim(); });

            // date があればそこから、無ければ year + month から年月を決める
            const date = parseDate(o.date);
            const year = date ? date.getFullYear() : parseInt(o.year, 10);
            const month = date ? date.getMonth() + 1 : parseInt(o.month, 10);
            const sortKey = date ? date.getTime() : new Date(year, (month || 1) - 1, 1).getTime();

            return {
                publish: parsePublish(o.publish),
                year: year,
                month: month,
                sortKey: sortKey,
                format: parseFormat(o.format || o.type || ""),
                titleJp: o.titlejp || "",
                titleEn: o.titleen || "",
                descJp: o.descjp || o.descriptionjp || "",
                descEn: o.descen || o.descriptionen || "",
                images: (o.images || o.image || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean),
                imageAlt: o.imagealt || ""
            };
        }).filter(function (e) {
            return e.publish && !isNaN(e.year) && (e.titleJp || e.titleEn);
        }).sort(function (a, b) { return a.sortKey - b.sortKey; });
    }

    /* ---------- Helpers ---------- */
    function escapeHTML(str) {
        return String(str).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function paragraphs(text) {
        return text.split(/\r?\n/).filter(function (l) { return l.trim(); })
            .map(function (l) { return "<p>" + escapeHTML(l) + "</p>"; }).join("");
    }

    function availableYears() {
        const set = {};
        events.forEach(function (e) { set[e.year] = true; });
        return Object.keys(set).map(Number).sort(function (a, b) { return b - a; });
    }

    function yearFromHash() {
        const y = parseInt(location.hash.replace("#", ""), 10);
        return isNaN(y) ? null : y;
    }

    /* ---------- Rendering ---------- */
    function renderYearSelect() {
        const select = document.getElementById("archive-year");
        if (!select) return;
        const lang = getLang();
        const years = availableYears();

        if (status !== "ok" || years.length === 0) {
            const label = status === "loading" ? (lang === "jp" ? "読み込み中…" : "Loading…")
                : status === "error" ? (lang === "jp" ? "読み込めません" : "Unavailable")
                    : "—";
            select.innerHTML = "<option>" + label + "</option>";
            select.disabled = true;
            return;
        }

        select.innerHTML = years.map(function (y) {
            return '<option value="' + y + '"' + (y === selectedYear ? " selected" : "") + ">" +
                escapeHTML(MESSAGES[lang].year(y)) + "</option>";
        }).join("");
        select.disabled = false;
    }

    function skeletonHTML() {
        let html = '<ol class="timeline" aria-hidden="true">';
        for (let i = 0; i < 3; i++) {
            html += '<li class="timeline-item"><span class="timeline-month"></span>' +
                '<div class="timeline-card">' +
                '<span class="skeleton-block skeleton-line skeleton-title"></span>' +
                '<span class="skeleton-block skeleton-line"></span>' +
                '<span class="skeleton-block skeleton-line skeleton-short"></span>' +
                "</div></li>";
        }
        return html + "</ol>";
    }

    function render() {
        const box = document.getElementById("archive-timeline");
        if (!box) return;
        const lang = getLang();
        const msg = MESSAGES[lang];

        renderYearSelect();

        if (status === "loading") {
            box.setAttribute("aria-busy", "true");
            box.innerHTML = skeletonHTML();
            return;
        }
        box.removeAttribute("aria-busy");

        if (status === "error") {
            box.innerHTML = '<p class="carousel-message">' + escapeHTML(msg.error) + "</p>";
            return;
        }

        const list = events.filter(function (e) { return e.year === selectedYear; });

        if (list.length === 0) {
            box.innerHTML = '<p class="carousel-message">' + escapeHTML(msg.empty) + "</p>";
            return;
        }

        let prevMonth = null;
        const items = list.map(function (e) {
            const title = lang === "jp" ? (e.titleJp || e.titleEn) : (e.titleEn || e.titleJp);
            const desc = lang === "jp" ? (e.descJp || e.descEn) : (e.descEn || e.descJp);

            // 同じ月の2件目以降は月ラベルを出さない（線上の点だけ残す）
            const showMonth = e.month && e.month !== prevMonth;
            prevMonth = e.month;

            const badge = e.format
                ? '<span class="upcoming-badge badge-' + e.format + '">' + escapeHTML(msg[e.format]) + "</span>"
                : "";

            const gallery = e.images.length
                ? '<div class="timeline-gallery" tabindex="0">' + e.images.map(function (src) {
                    return '<img src="' + escapeHTML(src) + '" alt="' + escapeHTML(e.imageAlt || title) + '" loading="lazy">';
                }).join("") + "</div>"
                : "";

            return '<li class="timeline-item' + (showMonth ? " has-month" : "") + '">' +
                '<span class="timeline-month">' + (showMonth ? escapeHTML(msg.month(e.month)) : "") + "</span>" +
                '<article class="timeline-card">' +
                badge +
                "<h4>" + escapeHTML(title) + "</h4>" +
                (desc ? '<div class="timeline-desc">' + paragraphs(desc) + "</div>" : "") +
                gallery +
                "</article></li>";
        }).join("");

        box.innerHTML = '<ol class="timeline">' + items + "</ol>";
    }

    function selectYear(year, updateHash) {
        selectedYear = year;
        if (updateHash && String(year) !== location.hash.replace("#", "")) {
            location.hash = year;
        }
        render();
    }

    /* ---------- Init ---------- */
    document.addEventListener("DOMContentLoaded", function () {
        if (!document.getElementById("archive-timeline")) return;

        const select = document.getElementById("archive-year");
        if (select) {
            select.addEventListener("change", function () {
                selectYear(parseInt(select.value, 10), true);
            });
        }

        document.addEventListener("languagechange", render);

        window.addEventListener("hashchange", function () {
            const y = yearFromHash();
            if (status === "ok" && y && availableYears().indexOf(y) !== -1 && y !== selectedYear) {
                selectYear(y, false);
            }
        });

        render();

        if (!/^https?:\/\//.test(CSV_URL)) {
            console.error("[events-archive] CSV_URL が未設定です。events-archive.js の先頭を確認してください。");
            status = "error";
            render();
            return;
        }

        fetch(CSV_URL)
            .then(function (res) {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.text();
            })
            .then(function (text) {
                events = toEvents(text);
                if (events.length === 0) console.warn("[events-archive] 掲載対象の行が0件です。publish列がTRUEか、見出し行が正しいか確認してください。");
                status = "ok";
                const years = availableYears();
                const fromHash = yearFromHash();
                // 初期値：URLの年 → なければ最新の年
                selectedYear = (fromHash && years.indexOf(fromHash) !== -1) ? fromHash : (years[0] || null);
                render();
            })
            .catch(function (err) {
                console.error(err);
                status = "error";
                render();
            });
    });
})();
