/** @type {import('./_venera_.js')} */
const MANWABA_SITE = "https://www.manwacs.cc";
const MANWABA_IMAGE_SOURCE = "https://tu.mwzu.cc";
const MANWABA_IMAGE_PAGE_SIZE = 100;
const MANWABA_AES_BLOCK_SIZE = 16;
const MANWABA_AES_KEY_SIZE = 32;

function isManwabaImage(bytes) {
  const header = String.fromCharCode(...bytes.subarray(0, 12));
  return header.startsWith("\xff\xd8\xff") ||
    header.startsWith("\x89PNG\r\n\x1a\n") ||
    header.startsWith("GIF87a") || header.startsWith("GIF89a") ||
    (header.startsWith("RIFF") && header.slice(8) === "WEBP");
}

function decodeManwabaImage(buffer, key) {
  if (isManwabaImage(new Uint8Array(buffer))) return buffer;

  // 漫蛙网页将 AES-CBC 的 IV 放在密文前一个分组。
  const iv = buffer.slice(0, MANWABA_AES_BLOCK_SIZE);
  const ciphertext = buffer.slice(MANWABA_AES_BLOCK_SIZE);
  if (!ciphertext.byteLength || ciphertext.byteLength % MANWABA_AES_BLOCK_SIZE !== 0) {
    throw new Error("漫蛙图片的密文长度无效");
  }
  const bytes = new Uint8Array(Convert.decryptAesCbc(ciphertext, key, iv));
  const padding = bytes[bytes.length - 1];
  const imageSize = bytes.length - padding;
  if (padding < 1 || padding > MANWABA_AES_BLOCK_SIZE ||
      !bytes.subarray(imageSize).every((byte) => byte === padding) || !isManwabaImage(bytes)) {
    throw new Error("漫蛙图片解码失败");
  }
  return bytes.buffer.slice(0, imageSize);
}

class ManWaBa extends ComicSource {
  name = "漫蛙吧";

  key = "manwaba";

  version = "1.0.5";

  minAppVersion = "1.4.0";

  url = "https://cdn.jsdelivr.net/gh/venera-app/venera-configs@main/manwaba.js";

  api = `${MANWABA_SITE}/api`;

  imageKeyRequest;

  getImageKey() {
    this.imageKeyRequest ??= this.fetchImageKey().catch((error) => {
      this.imageKeyRequest = undefined;
      throw error;
    });
    return this.imageKeyRequest;
  }

  async fetchImageKey() {
    const script = await Network.get(`${MANWABA_SITE}/static/assets/js/base.js`);
    if (script.status !== 200) {
      throw new Error(`漫蛙图片配置请求失败（HTTP ${script.status}）`);
    }
    const match = script.body.match(/\bAES_KEY\s*[:=]\s*(["'])([^"']+)\1/);
    if (!match) throw new Error("漫蛙网页缺少图片解码参数");
    return Convert.encodeUtf8(match[2]).slice(0, MANWABA_AES_KEY_SIZE);
  }

  async fetchChapterImages(epId, page) {
    const result = await this.fetchJson(`${this.api}/comic/image/${epId}`, {
      params: {
        page,
        page_size: MANWABA_IMAGE_PAGE_SIZE,
        image_source: encodeURIComponent(MANWABA_IMAGE_SOURCE),
      },
    });
    if (result.code !== 200) {
      throw new Error(`漫蛙章节 ${epId} 第 ${page} 页请求失败（${result.code}） ${result.msg}`);
    }
    const { images, pagination } = result.data;
    return { urls: images.map(({ url }) => url), pagination };
  }

  async fetchJson(url, { method = "GET", params, headers, payload } = {}) {
    const query = params && Object.entries(params).map(([key, value]) => `${key}=${value}`).join("&");
    const requestUrl = query ? `${url}?${query}` : url;
    const res = await Network.sendRequest(method, requestUrl, headers, payload);
    if (res.status !== 200) {
      throw new Error(`Invalid status code: ${res.status}, body: ${res.body}`);
    }
    return JSON.parse(res.body);
  }

  explore = [
    {
      title: this.name,
      type: "singlePageWithMultiPart",
      load: async () => {
        const params = { page: 1, pageSize: 6, type: "", flag: false };
        const { data } = await this.fetchJson(`${this.api}/home`, { params });
        const groups = {
          热门: data.comicList,
          最新完整版: data.gufengList,
          最新更新: data.xuanhuanList,
          热门收藏: data.xiaoyuanList,
        };
        function parseComic(comic) {
          return new Comic({
            id: comic.id.toString(),
            title: comic.title,
            subTitle: comic.author,
            cover: comic.pic,
            tags: comic.tags.split(","),
          });
        }
        return Object.fromEntries(
          Object.entries(groups).map(([title, comics]) => [title, comics.map(parseComic)])
        );
      },
    },
  ];

  categoryPaths = Object.freeze({
    "全部": "/cate",
    "热血": "/cate/hotblooded",
    "玄幻": "/cate/xuanhuan",
    "恋爱": "/cate/romance",
    "冒险": "/cate/adventure",
    "古风": "/cate/historical",
    "都市": "/cate/urban",
    "穿越": "/cate/transmigration",
    "奇幻": "/cate/fantasy",
    "其他": "/cate",
    "搞笑": "/cate/comedy",
    "少男": "/cate/shounen",
    "战斗": "/cate/action",
    "重生": "/cate/rebirth",
    "逆袭": "/cate/counterattack",
    "爆笑": "/cate/hilarious",
    "少年": "/cate/youth",
    "后宫": "/cate",
    "系统": "/cate/system",
    "BL": "/cate/bl",
    "韩漫": "/cate/manhwa",
    "完整版": "/cate/fullversion",
    "19r": "/cate/19plus",
    "台版": "/cate/taiwanver",
  });

  category = {
    title: this.name,
    parts: [{
      name: "类型",
      type: "fixed",
      itemType: "category",
      categories: Object.keys(this.categoryPaths),
      categoryParams: Object.keys(this.categoryPaths).map((label) => label === "全部" ? "" : label),
    }],
    enableRankingPage: false,
  };

  categoryComics = {
    load: async (category, param, options, page) => {
      const hasCategoryPath = Object.prototype.hasOwnProperty.call(this.categoryPaths, param);
      const path = hasCategoryPath ? this.categoryPaths[param] : "/cate";
      const url = this.api + path;
      const payload = JSON.stringify({
        page: { page, pageSize: 10 },
        category: "comic",
        sort: parseInt(options[2]),
        comic: {
          status: parseInt(options[0] == "2" ? -1 : options[0]),
          day: parseInt(options[1]),
          tag: param,
        },
        video: { year: 0, typeId: 0, typeId1: 0, area: "", lang: "", status: -1, day: 0 },
        novel: { status: -1, day: 0, sortId: 0 },
      });

      const data = await this.fetchJson(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        payload,
      }).then((res) => res.data.list);

      function parseComic(comic) {
        return new Comic({
          id: comic.url.split("/").pop(),
          title: comic.title,
          subTitle: comic.author,
          cover: comic.pic,
          tags: comic.tags.split(","),
          description: comic.intro,
          status: comic.status == 0 ? "连载中" : "已完结",
        });
      }
      return {
        comics: data.map(parseComic),
        maxPage: 100,
      };
    },
    optionList: [
      { options: ["2-全部", "0-连载中", "1-已完结"] },
      {
        options: ["0-全部", "1-周一", "2-周二", "3-周三", "4-周四", "5-周五", "6-周六", "7-周日"],
      },
      { options: ["0-更新", "1-新作", "2-畅销", "3-热门", "4-收藏"] },
    ],
  };

  search = {
    load: async (keyword, options, page) => {
      const pageSize = 20;
      const params = { keyword, type: "mh", page, pageSize };
      const { data } = await this.fetchJson(`${this.api}/search`, { params });
      const comics = data.list.map((item) => {
        return new Comic({
          id: item.id.toString(),
          title: item.title,
          subTitle: item.author,
          cover: item.cover,
          tags: item.tags.split(","),
          description: item.description,
          status: item.status == 0 ? "连载中" : "已完结",
        });
      });
      const maxPage = Math.ceil(data.total / pageSize);
      return {
        comics,
        maxPage,
      };
    },
  };

  comic = {
    loadInfo: async (id) => {
      const { data } = await this.fetchJson(`${this.api}/comic/${id}`);
      log("warning", this.name, `loadInfo: ${data}`);
      const chapterApi = `${this.api}/comic/chapter`;
      const params = { comicId: data.id, page: 1, pageSize: 1 };
      const { pagination } = await this.fetchJson(chapterApi, { params });
      const chapterRes = await this.fetchJson(chapterApi, {
        params: { ...params, pageSize: pagination.total },
      });
      const chapters = new Map(chapterRes.data.map((item) => [String(item.id), String(item.title)]));

      return new ComicDetails({
        title: data.title.toString(),
        subTitle: data.author.toString(),
        cover: data.cover,
        tags: {
          类型: data.tags.split(","),
          状态: data.status == 0 ? "连载中" : "已完结",
        },
        chapters,
        description: data.intro,
        updateTime: new Date(data.editTime * 1000).toLocaleDateString(),
      });
    },
    loadEp: async (comicId, epId) => {
      const firstPage = 1;
      const { urls, pagination } = await this.fetchChapterImages(epId, firstPage);
      const images = [...urls];
      for (let page = firstPage + 1; page <= pagination.total_pages; page++) {
        const next = await this.fetchChapterImages(epId, page);
        images.push(...next.urls);
      }
      if (images.length === 0 || images.length !== pagination.total) {
        throw new Error(`漫蛙章节 ${epId} 图片数量异常（${images.length}/${pagination.total}）`);
      }
      return { images };
    },
    onImageLoad: async () => {
      const key = await this.getImageKey();
      return {
        onResponse: (buffer) => decodeManwabaImage(buffer, key),
      };
    },
  };
}
