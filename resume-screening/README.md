# 简历智筛

基于 DeepSeek OCR 和 DeepSeek Flash 的简历筛选网页应用。支持 PDF、Word、图片和 TXT 简历，最多一次上传 10 份，每份不超过 15 MB。应用提取技能、概述、岗位匹配分、优势、待核实项和可验证的简历原文证据，并支持 CSV 导出。

## 使用

打开网站，填写招聘岗位与岗位要求，上传简历，然后填写 DeepSeek API Key 并点击“开始智能筛选”。如果服务端设置了 `DEEPSEEK_API_KEY`，页面中的 Key 可以留空。Key 不写入浏览器存储或项目文件；简历和分析结果仅保留在当前页面内存中。

简历会发送到 DeepSeek OCR API 和 Chat Completions API。模型分数仅供人工筛选参考，不应作为自动拒绝或录用依据。

## 开发

运行 `npm run build` 生成 `dist/server/index.js`。源文件包括 `page.html`、`app.js` 和 `worker/index.js`。运行 `node scripts/smoke-test.mjs` 验证服务端主要流程；测试使用模拟 API 响应，不消耗 DeepSeek 额度。

目前未提供 DeepSeek API Key，因此没有进行真实 API 调用验证。OCR 和模型调用均在服务端执行，使用官方接口：`/v1/tools/ocr` 和 `/chat/completions`。
