const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseLRC,
  mergeTranslation,
  activeLineIndex,
} = require("../dist/shared/lrc.js");
const {
  parseLooseJSON,
  CookieJar,
  decodeHTMLEntities,
} = require("../dist/main/qq/http.js");
const { parsePTUI, parseWeChatQRResponse } = require("../dist/main/qq/auth.js");
const {
  cdnBases,
  decodeQQLyric,
  fallbackBRs,
  QQMusicAPI,
  songFromQQ,
} = require("../dist/main/qq/api.js");
const { decodeText } = require("../dist/main/local.js");
const { walkAudioFiles } = require("../dist/main/local.js");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  parseBodianLyric,
  bodianFormEncode,
} = require("../dist/main/providers/bodian.js");
const { songFromKugou } = require("../dist/main/providers/kugou.js");

test("parseLRC handles repeated tags, offset, enhanced word tags and metadata", () => {
  const lines = parseLRC(
    "[ti:晴天]\n[offset:500]\n[00:01.00][00:10.50]故事的<00:01.20>小黄花\n[00:05.123]从出生那年\n[00:06.00]\n[00:07.00]就飘着",
  );
  assert.deepEqual(
    lines.map((l) => [Number(l.time.toFixed(3)), l.text]),
    [
      [0.5, "故事的小黄花"],
      [4.623, "从出生那年"],
      [5.5, ""],
      [6.5, "就飘着"],
      [10, "故事的小黄花"],
    ],
  );
});

test("mergeTranslation pairs lines by timestamp and skips '//' placeholders", () => {
  const merged = mergeTranslation(
    parseLRC("[00:01.00]Hello\n[00:02.00]World"),
    "[00:01.00]你好\n[00:02.00]//",
  );
  assert.equal(merged[0].translation, "你好");
  assert.equal(merged[1].translation, undefined);
});

test("activeLineIndex finds the current line", () => {
  const lines = parseLRC("[00:01.00]a\n[00:02.00]b\n[00:03.00]c");
  assert.equal(activeLineIndex(lines, 0.5), -1);
  assert.equal(activeLineIndex(lines, 2.5), 1);
  assert.equal(activeLineIndex(lines, 99), 2);
});

test("parseLooseJSON accepts JSONP and while(1) guards", () => {
  assert.deepEqual(parseLooseJSON('callback({"a":1})'), { a: 1 });
  assert.deepEqual(parseLooseJSON('while(1);{"b":2}'), { b: 2 });
  assert.equal(parseLooseJSON("<html>"), null);
});

test("parsePTUI keeps commas inside quoted nicknames", () => {
  const parsed = parsePTUI(
    "ptuiCB('0','0','https://ssl.ptlogin2.graph.qq.com/check_sig?a=1','0','登录成功！', '小明, 你好')",
  );
  assert.equal(parsed.code, "0");
  assert.equal(parsed.url, "https://ssl.ptlogin2.graph.qq.com/check_sig?a=1");
  assert.equal(parsed.nickname, "小明, 你好");
});

test("parseWeChatQRResponse recognizes scan and authorization states", () => {
  assert.deepEqual(
    parseWeChatQRResponse("window.wx_errcode=404;window.wx_code='';"),
    { code: "404", loginCode: "" },
  );
  assert.deepEqual(
    parseWeChatQRResponse("window.wx_errcode = 405; window.wx_code = 'abc';"),
    { code: "405", loginCode: "abc" },
  );
});

test("CookieJar matches domain and path like a browser", () => {
  const jar = new CookieJar();
  const url = new URL("https://ssl.ptlogin2.graph.qq.com/check_sig");
  const response = new Response(null, {
    headers: [
      ["set-cookie", "p_skey=abc; Domain=graph.qq.com; Path=/"],
      ["set-cookie", "host=1; Path=/check_sig"],
    ],
  });
  jar.collect(response, url);
  assert.equal(
    jar.header(new URL("https://graph.qq.com/oauth2.0/authorize")),
    "p_skey=abc",
  );
  assert.equal(jar.header(new URL("https://y.qq.com/")), "");
  assert.equal(jar.header(url), "host=1; p_skey=abc");
});

test("cdnBases upgrades domain nodes to HTTPS but keeps IP nodes on HTTP", () => {
  const bases = cdnBases([
    "http://ws.stream.qqmusic.qq.com",
    "http://1.2.3.4/",
  ]);
  assert.equal(bases[0], "https://ws.stream.qqmusic.qq.com/");
  assert.equal(bases[1], "http://1.2.3.4/");
  assert.equal(new Set(bases).size, bases.length);
});

test("fallbackBRs starts at the preferred quality without duplicates", () => {
  assert.deepEqual(fallbackBRs("lossless"), ["F000", "M800", "M500", "C400"]);
  assert.deepEqual(fallbackBRs("standard"), ["M500", "F000", "M800", "C400"]);
});

test("decodeQQLyric decodes HTML entities and base64 payloads", () => {
  assert.equal(decodeQQLyric("[00&#58;01.00]a&#32;b"), "[00:01.00]a b");
  assert.equal(
    decodeQQLyric(Buffer.from("[00:01.00]你好").toString("base64")),
    "[00:01.00]你好",
  );
  assert.equal(decodeQQLyric("no timestamps"), undefined);
  assert.equal(decodeHTMLEntities("&amp;&lt;&#x41;"), "&<A");
});

test("songFromQQ unwraps nested track_info rows", () => {
  const song = songFromQQ({
    songInfo: {
      mid: "m1",
      id: 7,
      name: "歌",
      singer: [{ name: "甲" }, { name: "乙" }],
      album: { mid: "al", name: "专辑" },
      interval: 200,
      file: { media_mid: "mm" },
      pay: { pay_play: 1 },
    },
  });
  assert.equal(song.key, "qq:m1");
  assert.equal(song.id, "m1");
  assert.equal(song.artist, "甲 / 乙");
  assert.equal(song.extra.mediaMid, "mm");
  assert.equal(song.vip, true);
  assert.match(song.cover, /M000al\.jpg$/);
});

test("QQ search uses the musicu endpoint and parses its response envelope", async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), body: JSON.parse(options.body) };
    return new Response(
      JSON.stringify({
        code: 0,
        req_1: {
          code: 0,
          data: {
            body: {
              song: {
                list: [{ songmid: "m1", songname: "晴天", singer: [] }],
              },
            },
          },
        },
      }),
      { status: 200 },
    );
  };
  try {
    const api = new QQMusicAPI(
      { isLoggedIn: false, uin: "0", gtk: 5381, cookieHeader: "" },
      () => "guid",
    );
    const songs = await api.searchSongs("晴天", 2, 5);
    assert.equal(request.url, "https://u.y.qq.com/cgi-bin/musicu.fcg");
    assert.equal(
      request.body.req_1.method,
      "DoSearchForQQMusicDesktop",
    );
    assert.equal(request.body.req_1.param.page_num, 2);
    assert.equal(songs[0].key, "qq:m1");
    assert.equal(songs[0].title, "晴天");
  } finally {
    global.fetch = originalFetch;
  }
});

test("parseBodianLyric drops word timings and splits repeated timestamps into translations", () => {
  const result = parseBodianLyric(
    "[kuwo:011]\n[00:01.000]<0,500>Hel<500,500>lo\n[00:01.000]你好\n[00:02.500]World",
  );
  assert.equal(result.lyric, "[00:01.000]Hello\n[00:02.500]World");
  assert.equal(result.translation, "[00:01.000]你好");
});

test("bodianFormEncode matches URLSearchParams-style escaping", () => {
  assert.equal(
    bodianFormEncode([
      ["q", "a b!(c)*~"],
      ["k", "中"],
    ]),
    "q=a+b%21%28c%29*%7E&k=%E4%B8%AD",
  );
});

test("songFromKugou splits 'Artist - Title' filenames and keeps quality hashes", () => {
  const song = songFromKugou({
    FileName: "<em>周杰伦</em> - 晴天",
    FileHash: "abc",
    HQFileHash: "def",
    SQFileHash: "ghi",
    Duration: 269,
    AlbumID: "1",
    MixSongID: "99",
    Image: "http://img/{size}/x.jpg",
    Privilege: 10,
  });
  assert.equal(song.title, "晴天");
  assert.equal(song.artist, "周杰伦");
  assert.equal(song.id, "ABC");
  assert.equal(song.extra.hashExhigh, "def");
  assert.equal(song.extra.hashLossless, "ghi");
  assert.equal(song.extra.albumAudioId, "99");
  assert.equal(song.cover, "https://img/300/x.jpg");
  assert.equal(song.vip, true);
});

test("decodeText reads GBK and UTF-8 BOM lyric files", () => {
  const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]); // "你好" in GBK
  assert.equal(decodeText(gbk), "你好");
  assert.equal(
    decodeText(Buffer.from("\uFEFF[00:01.00]hi", "utf8")),
    "[00:01.00]hi",
  );
});

test("walkAudioFiles scans nested and hidden subdirectories without duplicate files", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "melody-library-"));
  try {
    const nested = path.join(root, "album", "disc");
    const hidden = path.join(root, ".collection");
    fs.mkdirSync(nested, { recursive: true });
    fs.mkdirSync(hidden, { recursive: true });
    fs.writeFileSync(path.join(root, "root.mp3"), "");
    fs.writeFileSync(path.join(nested, "nested.FLAC"), "");
    fs.writeFileSync(path.join(hidden, "hidden.ogg"), "");
    fs.writeFileSync(path.join(nested, "cover.txt"), "");

    const files = await walkAudioFiles(root);
    assert.deepEqual(
      files.map((file) => path.relative(root, file)).sort(),
      ["album\\disc\\nested.FLAC", ".collection\\hidden.ogg", "root.mp3"].sort(),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
