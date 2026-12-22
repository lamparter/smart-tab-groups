export type Colour = `${chrome.tabGroups.Color}`;

export interface Topic {
  /** Also the title of the tab group. */
  name: string;
  /** Other group titles that count as this topic, so existing groups are reused. */
  aliases: string[];
  /** Preferred group colours, best first. The first is unique to each topic. */
  colours: [Colour, ...Colour[]];
  /**
   * Sites that are nearly always about this topic. "example.com" also matches
   * subdomains, "example.*" matches any country's domain, and a path such as
   * "example.com/news" narrows the match.
   */
  sites: string[];
  /** Sites that lean towards this topic, but which the page title can overrule. */
  looseSites: string[];
  /** Words that identify the topic by themselves. Plurals match automatically. */
  keywords: string[];
  /** Words that only count when something else agrees with them. */
  hints: string[];
}

/** Every colour Chrome offers for tab groups. */
export const ALL_COLOURS: Colour[] = [
  "blue", "green", "red", "pink", "orange", "yellow", "purple", "cyan", "grey",
];

/**
 * Deliberately broad. Chrome only has nine group colours, so nine topics is
 * the most that can each have a colour of their own.
 */
export const TOPICS: Topic[] = [
  {
    name: "Homework",
    aliases: ["school", "study", "studying", "revision", "schoolwork", "coursework"],
    colours: ["blue", "cyan", "purple"],
    sites: [
      "classroom.google.com", "khanacademy.org", "quizlet.com", "instructure.com",
      "brainly.com", "chegg.com", "sparknotes.com", "litcharts.com", "desmos.com",
      "wolframalpha.com", "symbolab.com", "mathway.com", "physicsandmathstutor.com",
      "savemyexams.com", "senecalearning.com", "sparxmaths.uk", "sparx-learning.com",
      "drfrost.org", "educake.co.uk", "bbc.co.uk/bitesize", "scholar.google.com",
      "jstor.org", "coursera.org", "edx.org", "turnitin.com", "satchelone.com",
    ],
    looseSites: ["edu", "ac.uk", "sch.uk", "duolingo.com", "geogebra.org"],
    keywords: [
      "homework", "coursework", "schoolwork", "assignment", "essay", "worksheet",
      "past paper", "mark scheme", "study guide", "flashcard", "revision", "gcse",
      "a-level", "exam", "thesis", "bibliography", "lab report", "algebra",
      "calculus", "trigonometry", "quadratic equation", "simultaneous equation",
      "pythagoras", "photosynthesis", "periodic table", "mitosis",
    ],
    hints: [
      "math", "maths", "mathematics", "biology", "chemistry", "physics", "history",
      "geography", "literature", "science", "lesson", "lecture", "study", "student",
      "school", "university", "explained", "wikipedia", "shakespeare", "equation",
    ],
  },
  {
    name: "Coding",
    aliases: ["code", "programming", "dev", "development"],
    colours: ["green", "cyan", "grey"],
    sites: [
      "github.com", "gitlab.com", "bitbucket.org", "stackoverflow.com", "npmjs.com",
      "pypi.org", "crates.io", "developer.mozilla.org", "developer.chrome.com",
      "docs.python.org", "typescriptlang.org", "nodejs.org", "react.dev", "codepen.io",
      "codesandbox.io", "stackblitz.com", "replit.com", "leetcode.com", "w3schools.com",
      "vercel.com", "netlify.com", "localhost", "127.0.0.1", "learn.microsoft.com",
    ],
    looseSites: ["dev.to", "stackexchange.com", "figma.com", "github.io"],
    keywords: [
      "programming", "javascript", "typescript", "python", "github", "source code",
      "web development", "compiler", "regex", "docker", "kubernetes", "node.js",
      "api reference", "debugging", "open source", "sql",
    ],
    hints: [
      "code", "coding", "api", "react", "rust", "java", "css", "html", "linux",
      "documentation", "docs", "library", "framework", "developer", "function",
      "tutorial", "algorithm", "database",
    ],
  },
  {
    name: "Entertainment",
    aliases: ["videos", "video", "music", "movies", "tv", "watch"],
    colours: ["red", "orange", "pink"],
    sites: [
      "netflix.com", "disneyplus.com", "primevideo.com", "hulu.com", "max.com",
      "crunchyroll.com", "bbc.co.uk/iplayer", "itv.com/watch", "channel4.com",
      "spotify.com", "soundcloud.com", "music.youtube.com", "music.apple.com",
      "tv.apple.com", "imdb.com", "letterboxd.com", "rottentomatoes.com",
    ],
    looseSites: ["youtube.com", "youtu.be", "vimeo.com", "dailymotion.com", "twitch.tv"],
    keywords: [
      "official trailer", "official video", "music video", "full episode", "movie",
      "soundtrack", "lyrics", "podcast", "anime", "box office",
    ],
    hints: ["film", "trailer", "episode", "season", "watch", "song", "album", "stream", "series"],
  },
  {
    name: "Social",
    aliases: ["social media", "chat", "friends", "messages"],
    colours: ["pink", "purple", "red"],
    sites: [
      "facebook.com", "instagram.com", "twitter.com", "x.com", "tiktok.com",
      "snapchat.com", "threads.net", "threads.com", "bsky.app", "mastodon.social",
      "discord.com", "whatsapp.com", "messenger.com", "telegram.org", "pinterest.*",
      "tumblr.com",
    ],
    looseSites: ["reddit.com"],
    keywords: ["direct message", "group chat"],
    hints: ["chat", "friend", "follower", "profile"],
  },
  {
    name: "Shopping",
    aliases: ["shop", "shops", "buying", "wishlist"],
    colours: ["orange", "yellow", "red"],
    sites: [
      "amazon.*", "ebay.*", "etsy.com", "aliexpress.com", "temu.com", "shein.*",
      "walmart.com", "target.com", "bestbuy.com", "argos.co.uk", "currys.co.uk",
      "johnlewis.com", "tesco.com", "sainsburys.co.uk", "asda.com", "ikea.com",
      "asos.com", "zalando.*", "vinted.*", "depop.com", "shop.app", "newegg.com",
    ],
    looseSites: ["myshopify.com", "shopping.google.com"],
    keywords: [
      "shopping", "add to cart", "add to basket", "checkout", "free delivery",
      "free shipping", "for sale", "discount code", "gift idea",
    ],
    hints: ["buy", "price", "shop", "store", "deal", "cheap", "sale", "basket", "cart", "order"],
  },
  {
    name: "News",
    aliases: ["current affairs", "headlines"],
    colours: ["yellow", "orange", "grey"],
    sites: [
      "bbc.co.uk/news", "bbc.com/news", "news.google.com", "cnn.com", "nytimes.com",
      "theguardian.com", "reuters.com", "apnews.com", "washingtonpost.com",
      "news.sky.com", "independent.co.uk", "telegraph.co.uk", "aljazeera.com",
      "ft.com", "bloomberg.com", "economist.com", "news.ycombinator.com",
      "theverge.com", "politico.com", "politico.eu",
    ],
    looseSites: ["bbc.co.uk", "bbc.com", "medium.com", "substack.com"],
    keywords: ["breaking news", "latest news", "headline", "world news"],
    hints: ["news", "politics", "election", "live updates", "opinion", "report"],
  },
  {
    name: "Gaming",
    aliases: ["games", "game"],
    colours: ["purple", "pink", "blue"],
    sites: [
      "store.steampowered.com", "steamcommunity.com", "epicgames.com", "roblox.com",
      "minecraft.net", "minecraft.wiki", "itch.io", "ign.com", "gamespot.com",
      "playstation.com", "xbox.com", "nintendo.*", "chess.com", "lichess.org",
      "poki.com", "coolmathgames.com", "speedrun.com", "nexusmods.com", "curseforge.com",
      "modrinth.com",
    ],
    looseSites: ["fandom.com"],
    keywords: [
      "gaming", "gameplay", "walkthrough", "minecraft", "roblox", "fortnite",
      "playstation", "xbox", "nintendo", "video game", "speedrun", "esports",
      "let's play",
    ],
    hints: ["game", "steam", "mod", "boss", "multiplayer", "patch notes", "quest"],
  },
  {
    name: "Travel",
    aliases: ["holiday", "holidays", "trip", "trips", "vacation"],
    colours: ["cyan", "blue", "green"],
    sites: [
      "booking.com", "airbnb.*", "expedia.*", "skyscanner.*", "kayak.*",
      "tripadvisor.*", "hotels.com", "trainline.com", "thetrainline.com",
      "nationalrail.co.uk", "ryanair.com", "easyjet.com", "britishairways.com",
      "google.com/travel", "lonelyplanet.com", "rome2rio.com",
    ],
    looseSites: ["google.com/maps", "maps.google.com", "maps.apple.com"],
    keywords: [
      "flight", "hotel", "itinerary", "things to do in", "city break", "train ticket",
      "boarding pass", "travel guide", "airport",
    ],
    hints: ["travel", "trip", "holiday", "vacation", "visit", "map", "directions", "beach"],
  },
  {
    name: "Work",
    aliases: ["office", "job", "productivity", "email"],
    colours: ["grey", "green", "blue"],
    sites: [
      "slack.com", "teams.microsoft.com", "atlassian.net", "asana.com", "monday.com",
      "trello.com", "linear.app", "zoom.us", "meet.google.com", "linkedin.com",
      "salesforce.com", "indeed.com", "airtable.com",
    ],
    looseSites: [
      "docs.google.com", "drive.google.com", "calendar.google.com", "mail.google.com",
      "outlook.live.com", "outlook.office.com", "office.com", "notion.so", "notion.com",
    ],
    keywords: ["invoice", "payroll", "meeting notes", "job application", "curriculum vitae"],
    hints: ["meeting", "project", "agenda", "inbox", "calendar", "job", "salary", "spreadsheet"],
  },
];
