const BAOZI_SITE = "https://www.baozimh.com";
const BAOZI_DOMAIN = "baozimh.com";
const BAOZI_PUBLIC_DOMAIN = "twmanga.com";
const BAOZI_PAGE_LIMIT = 36;

class Baozi extends ComicSource {
  // 此漫画源的名称
  name = "包子漫画";

  // 唯一标识符
  key = "baozi";

  version = "1.1.8";

  minAppVersion = "1.0.0";

  // 更新链接
  url = "https://cdn.jsdelivr.net/gh/venera-app/venera-configs@main/baozi.js";

  settings = {
    language: {
      title: "简繁切换",
      type: "select",
      options: [
        { value: "cn", text: "简体" },
        { value: "tw", text: "繁體" },
      ],
      default: "cn",
    },
    domains: {
      title: "主域名",
      type: "select",
      options: [
        { value: BAOZI_PUBLIC_DOMAIN, text: "twmanga.com（默认）" },
        { value: "www.baozimh.com", text: "www.baozimh.com（需网页验证）" },
        { value: "webmota.com" },
        { value: "kukuc.co" },
        { value: "dinnerku.com" },
      ],
      default: BAOZI_PUBLIC_DOMAIN,
    },
    cdn_domains: {
      title: "图片资源站域名",
      type: "select",
      options: [
        { value: "as-rsa1-usla.baozicdn.com" },
        { value: "ascn-a3.bzcdn.net" },
        { value: "asgb-a3.bzcdn.net" },
        { value: "as.baozimh.com" },
        { value: "s1.baozicdn.com" },
        { value: "", text: "默认" },
      ],
      default: "",
    },
    image_quality: {
      title: "图片质量",
      type: "select",
      options: [
        {
          value: "/w640",
          text: "640p"
        },
        {
          value: "",
          text: "原图"
        }
      ],
      default: "/w640",
    },
  };

  // 动态生成完整域名
  get lang() {
    return this.loadSetting("language") || this.settings.language.default;
  }
  get domain() {
    const domain = this.loadSetting("domains");
    // Include the old default saved by version 1.1.7.
    if (!domain || [BAOZI_DOMAIN, "bzmgcn.com", "baozimhcn.com"].includes(domain)) {
      return BAOZI_PUBLIC_DOMAIN;
    }
    return domain;
  }

  get baseUrl() {
    if (this.domain === "www.baozimh.com") return BAOZI_SITE;
    return `https://${this.lang}.${this.domain}`;
  }

  checkResponse(res) {
    if (res.status === 403 && res.body.includes('"challenge_required"')) {
      throw new Error("包子漫画需要浏览器验证，请在漫画源设置中打开网页登入，等待包子漫画首页出现。");
    }
    if (res.status !== 200) throw new Error("包子漫画请求失败，HTTP " + res.status);
  }

  async get(url) {
    const res = await Network.get(url);
    this.checkResponse(res);
    return res;
  }

  /// 账号
  account = {
    loginWithWebview: {
      url: BAOZI_SITE + "/",
      checkStatus: (url, title) => url === BAOZI_SITE + "/" && /^包子漫[畫画]/.test(title),
    },
    /// 登录
    /// 返回任意值表示登录成功
    login: async (account, pwd) => {
      let res = await Network.post(
        `${this.baseUrl}/api/bui/signin`,
        {
          "content-type":
            "multipart/form-data; boundary=----WebKitFormBoundaryFUNUxpOwyUaDop8s",
        },
        '------WebKitFormBoundaryFUNUxpOwyUaDop8s\r\nContent-Disposition: form-data; name="username"\r\n\r\n' +
        account +
        '\r\n------WebKitFormBoundaryFUNUxpOwyUaDop8s\r\nContent-Disposition: form-data; name="password"\r\n\r\n' +
        pwd +
        "\r\n------WebKitFormBoundaryFUNUxpOwyUaDop8s--\r\n"
      );
      this.checkResponse(res);
      let json = JSON.parse(res.body);
      if (typeof json.data !== "string" || !json.data) {
        throw new Error("包子漫画登入失败：" + (json.message || "服务器未返回登入凭据"));
      }
      let token = json.data;
      Network.setCookies(this.baseUrl, [
        new Cookie({
          name: "TSID",
          value: token,
          domain: this.baseUrl === BAOZI_SITE ? BAOZI_DOMAIN : this.domain,
        }),
      ]);
      return "ok";
    },

    // 退出登录时将会调用此函数
    logout: () => Network.deleteCookies(this.baseUrl),
    registerWebsite: BAOZI_SITE + "/user/signup",
  };

  /// 解析漫画列表
  parseComic(e) {
    let url = e.querySelector("a").attributes["href"];
    let id = url.split("/").pop();
    let title = e.querySelector("h3").text.trim();
    let cover = e.querySelector("a > amp-img").attributes["src"];
    let tags = e.querySelectorAll("div.tabs > span").map((e) => e.text.trim());
    let description = e.querySelector("small").text.trim();
    return {
      id: id,
      title: title,
      cover: cover,
      tags: tags,
      description: description,
    };
  }

  parseJsonComic(e) {
    return {
      id: e.comic_id,
      title: e.name,
      subTitle: e.author,
      cover: `https://static-tw.baozimh.com/cover/${e.topic_img}?w=285&h=375&q=100`,
      tags: e.type_names,
    };
  }

  /// 探索页面
  /// 一个漫画源可以有多个探索页面
  explore = [
    {
      /// 标题
      /// 标题同时用作标识符, 不能重复
      title: "包子漫画",

      /// singlePageWithMultiPart 或者 multiPageComicList
      type: "singlePageWithMultiPart",

      load: async () => {
        const res = await this.get(this.baseUrl + "/");
        let document = new HtmlDocument(res.body);
        let parts = document.querySelectorAll("div.index-recommend-items");
        let result = {};
        for (let part of parts) {
          let title = part.querySelector(".catalog-title").text.trim();
          let comics = part
            .querySelectorAll("div.comics-card")
            .map((e) => this.parseComic(e));
          if (comics.length > 0) {
            result[title] = comics;
          }
        }
        if (!Object.keys(result).length) throw new Error("包子漫画首页未返回发现列表");
        return result;
      },
    },
  ];

  /// 分类页面
  /// 一个漫画源只能有一个分类页面, 也可以没有, 设置为null禁用分类页面
  category = {
    /// 标题, 同时为标识符, 不能与其他漫画源的分类页面重复
    title: "包子漫画",
    parts: [
      {
        name: "类型",

        // fixed 或者 random
        // random用于分类数量相当多时, 随机显示其中一部分
        type: "fixed",

        // 如果类型为random, 需要提供此字段, 表示同时显示的数量
        // randomNumber: 5,

        categories: [
          "全部",
          "恋爱",
          "纯爱",
          "古风",
          "异能",
          "悬疑",
          "剧情",
          "科幻",
          "奇幻",
          "玄幻",
          "穿越",
          "冒险",
          "推理",
          "武侠",
          "格斗",
          "战争",
          "热血",
          "搞笑",
          "大女主",
          "都市",
          "总裁",
          "后宫",
          "日常",
          "韩漫",
          "少年",
          "其它",
        ],

        // category或者search
        // 如果为category, 点击后将进入分类漫画页面, 使用下方的`categoryComics`加载漫画
        // 如果为search, 将进入搜索页面
        itemType: "category",

        // 若提供, 数量需要和`categories`一致, `categoryComics.load`方法将会收到此参数
        categoryParams: [
          "all",
          "lianai",
          "chunai",
          "gufeng",
          "yineng",
          "xuanyi",
          "juqing",
          "kehuan",
          "qihuan",
          "xuanhuan",
          "chuanyue",
          "mouxian",
          "tuili",
          "wuxia",
          "gedou",
          "zhanzheng",
          "rexie",
          "gaoxiao",
          "danuzhu",
          "dushi",
          "zongcai",
          "hougong",
          "richang",
          "hanman",
          "shaonian",
          "qita",
        ],
      },
    ],
    enableRankingPage: false,
  };

  /// 分类漫画页面, 即点击分类标签后进入的页面
  categoryComics = {
    load: async (category, param, options, page) => {
      const query = `type=${encodeURIComponent(param)}&region=${options[0]}&state=${options[1]}&filter=*&page=${page}&limit=${BAOZI_PAGE_LIMIT}`;
      const locale = this.baseUrl === BAOZI_SITE ? "" : `&language=${this.lang}&__amp_source_origin=${encodeURIComponent(this.baseUrl)}`;
      const res = await this.get(`${this.baseUrl}/api/bzmhq/amp_comic_list?${query}${locale}`);
      let maxPage = null;
      let json = JSON.parse(res.body);
      if (!json.next) {
        maxPage = page;
      }
      return {
        comics: json.items.map((e) => this.parseJsonComic(e)),
        maxPage: maxPage,
      };
    },
    // 提供选项
    optionList: [
      {
        options: ["all-全部", "cn-国漫", "jp-日本", "kr-韩国", "en-欧美"],
      },
      {
        options: ["all-全部", "serial-连载中", "pub-已完结"],
      },
    ],
  };

  /// 搜索
  search = {
    load: async (keyword, options, page) => {
      const res = await this.get(`${this.baseUrl}/search?q=${encodeURIComponent(keyword)}`);
      let document = new HtmlDocument(res.body);
      let comics = document
        .querySelectorAll("div.comics-card")
        .map((e) => this.parseComic(e));
      return {
        comics: comics,
        maxPage: 1,
      };
    },

    // 提供选项
    optionList: [],
  };

  /// 收藏
  favorites = {
    /// 是否为多收藏夹
    multiFolder: false,
    /// 添加或者删除收藏
    addOrDelFavorite: async (comicId, folderId, isAdding) => {
      if (!isAdding) {
        let res = await Network.post(
          `${this.baseUrl}/user/operation_v2?op=del_bookmark&comic_id=${comicId}`
        );
        if (!res.status || res.status >= 400) {
          throw "Invalid status code: " + res.status;
        }
        return "ok";
      } else {
        let res = await Network.post(
          `${this.baseUrl}/user/operation_v2?op=set_bookmark&comic_id=${comicId}&chapter_slot=0`
        );
        if (!res.status || res.status >= 400) {
          throw "Invalid status code: " + res.status;
        }
        return "ok";
      }
    },
    // 加载收藏夹, 仅当multiFolder为true时有效
    // 当comicId不为null时, 需要同时返回包含该漫画的收藏夹
    loadFolders: null,
    /// 加载漫画
    loadComics: async (page, folder) => {
      const res = await this.get(`${this.baseUrl}/user/bookshelf_direct`);
      let document = new HtmlDocument(res.body);
      function parseComic(e) {
        let title = e.querySelector("h4 > a").text.trim();
        let url = e.querySelector("h4 > a").attributes["href"];
        let id = url.split("/").pop();
        let author = e
          .querySelector("div.info > ul")
          .children[1].text.split("：")[1]
          .trim();
        let description = e
          .querySelector("div.info > ul")
          .children[4].children[0].text.trim();

        return {
          id: id,
          title: title,
          subTitle: author,
          description: description,
          cover: e.querySelector("amp-img").attributes["src"],
        };
      }
      let comics = document
        .querySelectorAll("div.bookshelf-items")
        .map((e) => parseComic(e));
      return {
        comics: comics,
        maxPage: 1,
      };
    },
  };

  parseChapters(document) {
    const containers = ["#chapter-items", "#chapters_other_list"];
    const grouped = containers.flatMap((id) => document.querySelectorAll(id + " .comics-chapters > a"));
    const links = grouped.length ? grouped : document.querySelectorAll(".comics-chapters > a").reverse();
    const chapters = new Map();
    for (const link of links) {
      const href = link.attributes.href;
      const section = href?.match(/[?&]section_slot=(\d+)(?:&|$)/);
      const chapter = href?.match(/[?&]chapter_slot=(\d+)(?:&|$)/);
      const slot = section && chapter ? [section[1], chapter[1]] : href?.match(/\/(\d+)_(\d+)\.html(?:[?#]|$)/)?.slice(1);
      if (!slot) throw new Error("无法读取包子漫画章节链接：" + href);
      const id = slot[0] === "0" ? slot[1] : slot.join("_");
      chapters.set(id, link.text.trim());
    }
    if (!chapters.size) throw new Error("包子漫画详情页未返回章节目录");
    return chapters;
  }

  chapterUrl(comicId, epId) {
    const slot = /^(?:(\d+)_)?(\d+)$/.exec(epId);
    if (!slot) throw new Error("包子漫画章节编号无效：" + epId);
    const id = encodeURIComponent(comicId);
    const section = slot[1] ?? "0";
    return `${this.baseUrl}/user/page_direct?comic_id=${id}&section_slot=${section}&chapter_slot=${slot[2]}`;
  }

  chapterImageUrl(node) {
    const url = node.attributes["data-src"] || node.attributes.src;
    const match = /^(?:https?:)?\/\/([^/]+)(\/(?:w\d+\/)?[a-z]comic\/.+)$/i.exec(url);
    if (!match) throw new Error("包子漫画图片地址格式异常：" + url);
    const host = this.loadSetting("cdn_domains") || match[1];
    const quality = this.loadSetting("image_quality");
    const path = match[2].replace(/^\/w\d+(?=\/)/, "");
    return `https://${host}${quality}${path}`;
  }

  /// 单个漫画相关
  comic = {
    // 加载漫画信息
    loadInfo: async (id) => {
      const res = await this.get(`${this.baseUrl}/comic/${encodeURIComponent(id)}`);
      let document = new HtmlDocument(res.body);

      let title = document.querySelector("h1.comics-detail__title").text.trim();
      let cover = document.querySelector("div.l-content > div > div > amp-img")
        .attributes["src"];
      let author = document
        .querySelector(".comics-detail__author")
        .text.trim();
      let tags = document
        .querySelectorAll("div.tag-list > span")
        .map((e) => e.text.trim());
      tags = [...tags.filter((e) => e !== "")];
      let updateTime = document
        .querySelector("div.supporting-text > div > span > em")
        ?.text.trim()
        .replace("(", "")
        .replace(")", "");
      if (!updateTime) {
        const getLastChapterText = () => {
          // 合并所有章节容器（处理可能存在多个列表的情况）
          const containers = [
            ...document.querySelectorAll(
              "#chapter-items, #chapters_other_list"
            ),
          ];
          let allChapters = [];
          containers.forEach((container) => {
            const chapters = container.querySelectorAll(".comics-chapters > a");
            allChapters.push(...Array.from(chapters));
          });
          const lastChapter = allChapters[allChapters.length - 1];
          return (
            lastChapter?.querySelector("div > span")?.text.trim() ||
            "暂无更新信息"
          );
        };
        updateTime = getLastChapterText();
      }
      let description = document
        .querySelector("p.comics-detail__desc")
        .text.trim();
      const chapters = this.parseChapters(document);
      let recommend = [];
      for (let c of document.querySelectorAll("div.recommend--item")) {
        if (c.querySelectorAll("div.tag-comic").length > 0) {
          let title = c.querySelector("span").text.trim();
          let cover = c.querySelector("amp-img").attributes["src"];
          let url = c.querySelector("a").attributes["href"];
          let id = url.split("/").pop();
          recommend.push({
            id: id,
            title: title,
            cover: cover,
          });
        }
      }
      // updateTime 将 Y年 M月 D日 转化为 Y-M-D
      let updateDate = updateTime
        .replace(/年/g, "-")
        .replace(/月/g, "-")
        .replace(/日/g, "");

      return new ComicDetails({
        title: title,
        cover: cover,
        description: description,
        tags: {
          作者: [author],
          标签: tags,
        },
        chapters: chapters,
        recommend: recommend,
        updateTime: updateDate,
      });
    },
    loadEp: async (comicId, epId) => {
      const url = this.chapterUrl(comicId, epId);
      const res = await this.get(url);
      const doc = new HtmlDocument(res.body);
      const images = doc.querySelectorAll(".comic-contain .comic-contain__item")
        .map((node) => this.chapterImageUrl(node));
      if (!images.length) throw new Error("包子漫画章节未返回正文图片");
      return { images };
    },
  };
}
