# 行程天氣總覽

多組人員行程的天氣看板，部署在 GitHub Pages。

- `index.html`：網頁本身（天氣即時向 Open-Meteo 取得）
- `data.json`：行程資料（由網頁的「編輯行程」發布時自動更新）

## 管理者如何編輯

1. 打開網站，點頁尾「編輯行程（管理者）」。
2. 第一次使用：展開「GitHub 發布設定」，填入帳號、repo、存取權杖並儲存（權杖只存在你的瀏覽器）。
3. 修改後按「儲存並發布」，約 1 分鐘後同仁重新整理即可看到。

## 資料來源

- 預報：Open-Meteo（ECMWF、NOAA GFS、DWD ICON 等模型）
- 歷年同期平均：Open-Meteo Historical Weather API（ERA5 再分析），過去 10 年、前後 3 天

## 中央氣象署預報（台灣地點）

- 台灣地點未來 7 天的預報使用中央氣象署開放資料（F-D0047-091 臺灣各縣市未來1週逐12小時天氣預報）。
- `.github/workflows/cwa.yml` 每 3 小時執行 `.github/scripts/fetch-cwa.mjs`，把資料整理成 `data/cwa.json`；網頁只讀這個檔案。
- 授權碼存在 repo 的 **Settings → Secrets and variables → Actions**，名稱 `CWA_KEY`，不會出現在程式碼或網頁中。
- `data/cwa.json` 讀不到或超過 36 小時未更新時，網頁自動改用 Open-Meteo。

## 歷年同期平均（預先計算）

- GitHub Actions「預先計算歷年同期平均」（`.github/workflows/climate.yml`）把每段行程的歷年同期平均算好，存成 `data/climate.json`，同仁打開網站時就不必各自發出幾十個歷史資料請求。
- 觸發時機：`data.json` 有變動（編輯頁「儲存並發布」）、計算程式修改，以及每天台灣時間 03:43 檢查一次。不需要任何金鑰。
- 計算方式與 `index.html` 的 `computeClimate()`、`climKey()` 相同；若修改其中一邊（例如 `CONFIG.climateYears`、`climateWindow`），另一邊（`.github/scripts/fetch-climate.mjs`）也要一起改。
- 剛發布、排程還沒算好的新行程，網頁會自己計算，不影響使用。
