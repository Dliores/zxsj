/* data/example.js —— 网页直开（file://）与「恢复初始示例」共用的唯一示例数据
   仅含虚构的「示例手机号 / 示例角色 1~6」，不含任何真实账号或昵称。
   由项目根目录 示例数据.json 生成，改动示例配置时请同步两处。 */
'use strict';
function exampleData(){
  const d = {
  "version": 8,
  "accounts": [
    {
      "id": "a_exebluz4",
      "name": "示例手机号",
      "regions": [
        {
          "id": "n_exw678qf",
          "ord": 1,
          "name": "风华绝代",
          "roles": [
            {
              "id": "c_exkclp9y",
              "name": "示例角色 1",
              "uid": "",
              "job": "青云"
            },
            {
              "id": "c_exx1pr1h",
              "name": "示例角色 2",
              "uid": "",
              "job": "鬼王"
            },
            {
              "id": "c_exg3le9d",
              "name": "示例角色 3",
              "uid": "",
              "job": "灵汐"
            }
          ],
          "children": [],
          "mc": {
            "days": 15,
            "state": ""
          }
        },
        {
          "id": "n_ex6otjr2",
          "ord": 5,
          "name": "一剑诛仙",
          "roles": [
            {
              "id": "c_exuwljtt",
              "name": "示例角色 4",
              "uid": "",
              "job": "天音"
            },
            {
              "id": "c_ex0nqudy",
              "name": "示例角色 5",
              "uid": "",
              "job": "焚香"
            },
            {
              "id": "c_excrqpcn",
              "name": "示例角色 6",
              "uid": "",
              "job": "合欢"
            }
          ],
          "children": [],
          "mc": null
        }
      ]
    }
  ],
  "tasks": {
    "daily": [
      {
        "id": "d6",
        "name": "仙府演武（挂机收菜）",
        "max": 1
      },
      {
        "id": "d_demo_fybox",
        "name": "风云箱子",
        "max": 3
      }
    ],
    "weekly": [
      {
        "id": "wk_zx1",
        "name": "斩妖诛邪（一）五人本",
        "alias": "孤星启明·锋芒",
        "track": "zx",
        "desc": "本周通关 3 次雾隐长生版本 5人大型副本（鬼戏幻伶台、碎妄覆长生）",
        "max": 3
      },
      {
        "id": "wk_zx2",
        "name": "斩妖诛邪（二）团本",
        "alias": "孤星启明·锋芒",
        "track": "zx",
        "desc": "本周通关 3 次雾隐长生版本 10人团本（千骸化烈蛊、酆都问生死、冥殿断轮回）",
        "max": 3
      },
      {
        "id": "wk_zx3",
        "name": "斩妖诛邪（三）天墟",
        "alias": "孤星启明·锋芒",
        "track": "zx",
        "desc": "本周累计通关任意天墟秘境 3 次",
        "max": 3
      },
      {
        "id": "wk_fs1",
        "name": "浮生闲趣（一）邪枭",
        "alias": "舜华",
        "track": "fs",
        "desc": "本周完成 尸雾侵袭 / 邪枭事件 / 伏魔净煞，合计 2 次",
        "max": 2
      },
      {
        "id": "wk_fs2",
        "name": "浮生闲趣（二）箱子",
        "alias": "舜华",
        "track": "fs",
        "desc": "本周累计领取 破雾灵祝 3 次（也是银两袋来源之一）",
        "max": 3
      },
      {
        "id": "wk_fs3",
        "name": "浮生闲趣（三）新风云",
        "alias": "舜华",
        "track": "fs",
        "desc": "本周累计参与 瘴地诡录·靖邪 10 次（死亡沼泽，每天 8 点刷新，每批随机 6 个事件）",
        "max": 10
      },
      {
        "id": "wk_fs4",
        "name": "浮生闲趣（四）挖宝",
        "alias": "舜华",
        "track": "fs",
        "desc": "本周累计 寻珍 20 次",
        "max": 20
      },
      {
        "id": "wk_qx1",
        "name": "群雄争锋（一）押镖",
        "alias": "一阶·锻身",
        "track": "qx",
        "desc": "本周累计参与 烽行险道 3 次（北荒战云限时玩法）",
        "max": 3
      },
      {
        "id": "wk_qx2",
        "name": "群雄争锋（二）暮野",
        "alias": "一阶·锻身",
        "track": "qx",
        "desc": "本周参与 暮野封妖 1 次",
        "max": 1
      },
      {
        "id": "wk_qx3",
        "name": "群雄争锋（三）北荒",
        "alias": "一阶·锻身",
        "track": "qx",
        "desc": "本周累计完成 北荒战云 5 次",
        "max": 5
      },
      {
        "id": "wk_qx4",
        "name": "群雄争锋（四）帮派",
        "alias": "一阶·锻身",
        "track": "qx",
        "desc": "本周参与 帮派联赛 / 冥滩问战 1 次",
        "max": 1
      }
    ]
  },
  "exceptions": {
    "daily": {},
    "weekly": {}
  },
  "act": {
    "target": 2000,
    "priority": [],
    "remindTasks": [],
    "remindGap": 0,
    "tiers": [
      {
        "id": "t1",
        "at": 500,
        "name": "活跃宝箱①",
        "val": 750,
        "items": "银两×750、社交碎片×30、仙引灵券×1、云游珍藏盲盒Ⅰ×1、元气×400"
      },
      {
        "id": "t2",
        "at": 1000,
        "name": "活跃宝箱②",
        "val": 2000,
        "items": "银两×2000、全精符×20、仙引灵券×1、云游珍藏盲盒Ⅰ×1、元气×600"
      },
      {
        "id": "t3",
        "at": 1500,
        "name": "活跃宝箱③",
        "val": 5000,
        "items": "银两×5000、玄阴月魄×4、云游珍藏盲盒Ⅰ×1、精魄自选礼包·良×15、元气×800"
      },
      {
        "id": "t4",
        "at": 2000,
        "name": "活跃宝箱④",
        "val": 12250,
        "items": "银两×12250、机巧囊·一×1、云游珍藏盲盒Ⅱ×2、精魄自选礼包·珍×20、元气×1200"
      }
    ],
    "daily": [],
    "weekly": [
      {
        "id": "aw_zx1",
        "taskId": "wk_zx1",
        "steps": [
          0,
          0,
          600
        ]
      },
      {
        "id": "aw_zx2",
        "taskId": "wk_zx2",
        "steps": [
          0,
          0,
          600
        ]
      },
      {
        "id": "aw_zx3",
        "taskId": "wk_zx3",
        "steps": [
          0,
          0,
          800
        ]
      },
      {
        "id": "aw_fs1",
        "taskId": "wk_fs1",
        "steps": [
          0,
          200
        ]
      },
      {
        "id": "aw_fs2",
        "taskId": "wk_fs2",
        "steps": [
          0,
          0,
          500
        ]
      },
      {
        "id": "aw_fs3",
        "taskId": "wk_fs3",
        "steps": [
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          600
        ]
      },
      {
        "id": "aw_fs4",
        "taskId": "wk_fs4",
        "steps": [
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          700
        ]
      },
      {
        "id": "aw_qx1",
        "taskId": "wk_qx1",
        "steps": [
          0,
          0,
          200
        ]
      },
      {
        "id": "aw_qx2",
        "taskId": "wk_qx2",
        "steps": [
          500
        ]
      },
      {
        "id": "aw_qx3",
        "taskId": "wk_qx3",
        "steps": [
          0,
          0,
          0,
          0,
          600
        ]
      },
      {
        "id": "aw_qx4",
        "taskId": "wk_qx4",
        "steps": [
          700
        ]
      }
    ]
  },
  "dungeons": {
    "cats": [
      {
        "id": "d5n",
        "name": "5人小队 · 普通",
        "dungeons": [
          {
            "id": "n5d",
            "name": "鬼戏幻伶台",
            "diff": "普通",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 0,
            "need": 3,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "n5e",
            "name": "碎妄覆长生",
            "diff": "普通",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 0,
            "need": 3,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          }
        ]
      },
      {
        "id": "d5h",
        "name": "5人小队 · 困难",
        "dungeons": [
          {
            "id": "h5d",
            "name": "鬼戏幻伶台",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 1,
            "need": 3,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "h5e",
            "name": "碎妄覆长生",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 1,
            "need": 3,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "dg_demo_new",
            "name": "新副本",
            "limit": "daily",
            "levels": [],
            "act": 0,
            "dropPer": 1,
            "dropMax": 0
          }
        ]
      },
      {
        "id": "d10n",
        "name": "10人团队 · 普通",
        "dungeons": [
          {
            "id": "n10a",
            "name": "千骸化烈蛊",
            "diff": "普通",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 2,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          }
        ]
      },
      {
        "id": "d10h",
        "name": "10人团队 · 困难",
        "dungeons": [
          {
            "id": "h10a",
            "name": "千骸化烈蛊",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 2,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "h10b",
            "name": "酆都问生死",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 2,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "h10c",
            "name": "冥殿断轮回",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 2,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          }
        ]
      },
      {
        "id": "ddyn",
        "name": "动态困难",
        "dungeons": [
          {
            "id": "dy1",
            "name": "酆都问生死",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 1,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "dy2",
            "name": "冥殿断轮回",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 1,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          },
          {
            "id": "dy3",
            "name": "千骸化烈蛊",
            "diff": "困难",
            "limit": "weekly",
            "levels": [],
            "act": 0,
            "dropPer": 1,
            "need": 1,
            "bosses": [],
            "floorMin": 0,
            "actMode": "off",
            "dropMax": 0
          }
        ]
      },
      {
        "id": "dtx",
        "name": "天墟秘境",
        "special": "tianxu",
        "dungeons": [
          {
            "id": "tx1",
            "name": "天墟秘境",
            "diff": "天墟",
            "limit": "weekly",
            "levels": [
              "第1层",
              "第2层",
              "第3层",
              "第4层",
              "第5层",
              "第6层",
              "第7层",
              "第8层",
              "第9层",
              "第10层"
            ],
            "act": 0,
            "dropPer": 2,
            "need": 3,
            "bosses": [],
            "floorMin": 5,
            "actMode": "off",
            "dropMax": 0
          }
        ]
      }
    ],
    "prog": {},
    "drops": {},
    "manual": {},
    "selRole": "",
    "sortBy": "",
    "catsOrder": [],
    "dropName": "每周银两袋",
    "dropMaxTotal": 10,
    "bagVal": 10000
  },
  "auction": {
    "price": 46500,
    "people": 21,
    "bid": 37228,
    "fee": 0.05,
    "buyout": 0,
    "minInc": 10000,
    "otherBid": 0
  },
  "jobs": [
    {
      "name": "青云",
      "C": true,
      "T": false,
      "milk": false
    },
    {
      "name": "鬼王",
      "C": true,
      "T": true,
      "milk": false
    },
    {
      "name": "灵汐",
      "C": true,
      "T": false,
      "milk": true
    },
    {
      "name": "天音",
      "C": true,
      "T": false,
      "milk": true
    },
    {
      "name": "焚香",
      "C": true,
      "T": false,
      "milk": false
    },
    {
      "name": "合欢",
      "C": true,
      "T": false,
      "milk": false
    },
    {
      "name": "青丘",
      "C": true,
      "T": true,
      "milk": false
    }
  ],
  "_fyBoxFix": true,
  "theme": {
    "bg": false,
    "bgMode": "cover",
    "bgDim": 0.55,
    "panelColor": "#151f2b",
    "panelAlpha": 0.9,
    "accent": "#5fc9a6"
  },
  "tracks": [
    {
      "id": "zx",
      "name": "斩妖诛邪",
      "alias": "孤星启明·锋芒",
      "tasks": [
        {
          "id": "zx1",
          "name": "（一）",
          "alias": "",
          "need": 3,
          "act": 600,
          "desc": "本周通关 3 次雾隐长生版本 5人大型副本（鬼戏幻伶台、碎妄覆长生）"
        },
        {
          "id": "zx2",
          "name": "（二）",
          "alias": "",
          "need": 3,
          "act": 600,
          "desc": "本周通关 3 次雾隐长生版本 10人团本（千骸化烈蛊、酆都问生死、冥殿断轮回）"
        },
        {
          "id": "zx3",
          "name": "（三）",
          "alias": "",
          "need": 3,
          "act": 800,
          "desc": "本周累计通关任意天墟秘境 3 次"
        }
      ]
    },
    {
      "id": "fs",
      "name": "浮生闲趣",
      "alias": "舜华",
      "tasks": [
        {
          "id": "fs1",
          "name": "（一）",
          "alias": "",
          "need": 2,
          "act": 200,
          "desc": "本周完成 尸雾侵袭 / 邪枭事件 / 伏魔净煞，合计 2 次"
        },
        {
          "id": "fs2",
          "name": "（二）",
          "alias": "",
          "need": 3,
          "act": 500,
          "desc": "本周累计领取 破雾灵祝 3 次（也是银两袋来源之一）"
        },
        {
          "id": "fs3",
          "name": "（三）",
          "alias": "",
          "need": 10,
          "act": 600,
          "desc": "本周累计参与 瘴地诡录·靖邪 10 次（死亡沼泽，每天 8 点刷新，每批随机 6 个事件）"
        },
        {
          "id": "fs4",
          "name": "（四）",
          "alias": "",
          "need": 20,
          "act": 700,
          "desc": "本周累计 寻珍 20 次"
        }
      ]
    },
    {
      "id": "wd",
      "name": "问道试龙",
      "alias": "玉尾·壹",
      "tasks": []
    },
    {
      "id": "qx",
      "name": "群雄争锋",
      "alias": "一阶·锻身",
      "tasks": [
        {
          "id": "qx1",
          "name": "（一）",
          "alias": "",
          "need": 3,
          "act": 200,
          "desc": "本周累计参与 烽行险道 3 次（北荒战云限时玩法）"
        },
        {
          "id": "qx2",
          "name": "（二）",
          "alias": "",
          "need": 1,
          "act": 500,
          "desc": "本周参与 暮野封妖 1 次"
        },
        {
          "id": "qx3",
          "name": "（三）",
          "alias": "",
          "need": 5,
          "act": 600,
          "desc": "本周累计完成 北荒战云 5 次"
        },
        {
          "id": "qx4",
          "name": "（四）",
          "alias": "",
          "need": 1,
          "act": 700,
          "desc": "本周参与 帮派联赛 / 冥滩问战 1 次"
        }
      ]
    }
  ]
};
  /* 示例月卡固定 15 天，按打开当天动态算截止时间，避免离线示例日期过期 */
  const end = shiftDate(todayStr(0), 15);
  const endAt = Date.now() + 15 * 86400000;
  (d.accounts||[]).forEach(a=>(a.regions||[]).forEach(r=>{
    if(r && r.mc && r.mc.days){ r.mc.end = end; r.mc.endAt = endAt; }
  }));
  return d;
}
