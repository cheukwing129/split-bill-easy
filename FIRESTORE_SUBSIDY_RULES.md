# 資助儲存：Firestore 規則遷移

## 狀態

資助寫入 `meetings/{meetingId}/expenses/{expenseId}`，沿用原有花費欄位，另加：

- `isSubsidy: true`
- `subsidySource: 'member' | 'external'`

`permission-denied` 表示正式 Firestore 拒絕了寫入；未讀取正式規則前，不能單憑錯誤碼斷定是哪一項條件不符。若普通花費可儲存而資助不可，新增欄位未納入允許清單是主要檢查點。亦須檢查封存狀態及其他既有資料驗證。

## 最小遷移

先備份目前已發布的完整規則，再在原有規則中整合以下修改；本文件不是可取代全套規則的版本。

1. 在 expenses 文件的欄位 `keys().hasOnly([...])` 加入 `isSubsidy`、`subsidySource`。不要放進 `hasAll`，以兼容舊花費。
2. 若 update 使用 `diff(...).affectedKeys().hasOnly([...])`，亦加入這兩個欄位。
3. 將以下 helper 加在既有 `/databases/{database}/documents` 區塊，並在原本的花費驗證條件中加上 `&& validSubsidyMetadata(data)`（`data` 依原函式參數名稱替換）。
4. 保留原有金額、付款人、分攤名單、自訂分攤、封存、時間及存取限制，不新增無條件 allow。

```firestore
function validSubsidyMetadata(data) {
  return (!data.keys().hasAny(['isSubsidy']) || data.isSubsidy is bool)
    && (!data.keys().hasAny(['subsidySource'])
      || (data.keys().hasAny(['isSubsidy'])
        && data.isSubsidy == true
        && data.subsidySource in ['member', 'external']));
}
```

## 驗證後發布

用 Firestore Rules Playground 或 Emulator 驗證：舊普通花費可新增／修改；兩種資助均可新增／修改；非法來源及非布林標記被拒絕；封存聚會不可寫入；原有參加者與金額限制仍生效。發布後用獨立測試聚會檢查兩種資助的實際新增、修改、刪除及還原。

目前本機測試只驗證前端資料及錯誤處理，未驗證或發布正式 Firestore 規則。
