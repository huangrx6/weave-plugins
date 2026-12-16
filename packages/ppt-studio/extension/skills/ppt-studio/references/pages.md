# 写入页面

每页用大纲原 id、prototype 和 slots。每页只讲一个判断，保留支撑材料。长解释写 notes。插件负责颜色、尺寸、具体坐标、版式与图片规格。下例仅示范字段，按当前材料填写。

```json
{
  "mode": "merge",
  "slides": [
    {"id":"p01","prototype":"cover","slots":{"title":"冷萃试销复盘","subtitle":"下一轮门店计划"}},
    {"id":"p02","prototype":"split","layout":{"variant":"right"},"slots":{"title":"午后补货","bullets":["记录门店售罄时间","调整下一批到货时间"]},"visuals":[{"id":"store","subject":"午后取餐台的冷萃咖啡","focus":"三只透明玻璃瓶","scene":"窗外是虚化的写字楼","subjectEn":"Cold brew on a café counter","detailsEn":"Three glass bottles, blurred offices outside"}]},
    {"id":"p03","prototype":"chart","slots":{"title":"日均销量对比","chartType":"col","categories":["办公区","社区"],"series":[{"name":"罐数","values":[36,21]}],"source":"试销台账"}}
  ]
}
```

| prototype | slots |
| --- | --- |
| cover | title，可选 eyebrow、subtitle、meta |
| section | title、number、subtitle |
| statement | statement，可选 title、supporting |
| points | title、items 数组，1–4 项，每项 heading、body |
| split | title、heading、bullets 文本数组或 body，至多 6 条 |
| stats | title、metrics 数组，1–4 项，每项 value、label、detail |
| chart | title、chartType 选 bar/col/line/pie/doughnut、categories、series，values 必须为等长数值数组，可选 stacked、takeaways |
| compare | title、columns 数组，2–3 列，每列 heading、points 文本数组，可选 tag、highlight |
| process | title、steps 数组，1–6 步，每步 step、heading、detail |
| table | title、headers 文本数组、rows 等宽二维数组，每页最多 8 行，可选 note |
| quote | quote、author、role |
| closing | title、subtitle、nextSteps 文本数组、contact |

来源写入支持的页面的 source。超长内容按逻辑拆页。版式默认 auto。points 和 stats 可选 rows、columns、focus；cover 和 split 可选 left、right、square、plain（无图）。按需填写 layout.variant。

## 配图

只有需要图片的 cover 或 split 才写 1–2 条 visuals。用 subject、focus、scene、details 讲清主体、环境、材质、动作。需要精确光影或镜头可写 lighting、camera。可用 focusX 指定焦点横向位置（0–100）。提供 subjectEn 和 detailsEn 用于英文版，指定镜头和光影时一并提供 cameraEn 和 lightingEn。不同页面保持产品外观与人物一致。换版后从 ppt_get_state 的页面 imagePlan 读取最新建议尺寸、构图、色彩、留白和光影。可用 ppt_create_visual 的 imagePrompt 补充描述或 localPath 导入用户指定的真实图片。不画 SVG，不要求用户付费生图，不生成假的数据截图。

修改第三页标题的示例为 `{"mode":"patch","slides":[{"slideIndex":3,"slots":{"title":"结论标题"}}]}`。先读取当前版本，修改时在请求顶层传入 expectedRevision。修改数组时提交完整数组。遇到错误时只修正报错的页，重新检查。
