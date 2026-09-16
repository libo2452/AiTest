# list-compare-util

对比「拉取数据」与「本地库数据」两个 List，按唯一键归类出新增、修改、删除集合。内容对比默认忽略数据库审计/技术字段（创建人、创建时间、更新人、删除标记、乐观锁版本、租户等）。

## 用法

```java
List<Sku> pulled = fetchFromRemote();
List<Sku> stored = skuMapper.selectList(null);

ListCompareResult<Sku> result = ListCompareUtils.compare(
        pulled,
        stored,
        Sku::getSkuCode);

skuMapper.insertBatch(result.getToInsert());
skuMapper.updateBatchById(result.getToUpdate()); // 默认已回填本地 id
skuMapper.deleteBatchIds(
        result.getToDelete().stream().map(Sku::getId).collect(Collectors.toList()));
```

组合唯一键：

```java
ListCompareResult<Order> result = ListCompareUtils.compare(
        pulled,
        stored,
        ListCompareUtils.compositeKey(Order::getShopId, Order::getOuterNo));
```

额外忽略字段、回填创建信息：

```java
CompareOptions<Sku> options = CompareOptions.<Sku>builder()
        .extraIgnoreFields("remark", "extJson")
        .retainLocalFields("createBy", "createTime")
        .build();

ListCompareResult<Sku> result = ListCompareUtils.compare(pulled, stored, Sku::getSkuCode, options);
```

字段上也可用 `@DiffIgnore` 永久排除。

## 规则

- 远程有、本地无：新增
- 两边都有且业务字段不同：修改（`toUpdate` 为远程对象；默认把本地 `id` 写回去）
- 本地有、远程无：删除
- `createBy` / `createTime` / `updateBy` / `updateTime` / `delFlag` / `version` / `tenantId` 等不参与内容对比
- `BigDecimal` 按数值比较（`1.0` 与 `1.00` 视为相同）
- 空集合、null 元素、null 唯一键会被跳过；同一列表重复键保留最后一条

## 构建

```bash
cd list-compare-util
mvn test
```
