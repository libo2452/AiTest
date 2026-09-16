package com.common.compare;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ListCompareUtilsTest {

    @Test
    void insertsWhenKeyOnlyExistsInRemote() {
        Sku remote = sku("A001", "Apple", "1.00", null);
        Sku local = sku("B002", "Banana", "2.00", 2L);

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode);

        assertEquals(Collections.singletonList(remote), result.getToInsert());
        assertEquals(Collections.singletonList(local), result.getToDelete());
        assertTrue(result.getToUpdate().isEmpty());
        assertTrue(result.hasChanges());
        assertEquals(2, result.changeCount());
    }

    @Test
    void updatesWhenBusinessFieldsDiffer() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        local.setCreateBy("admin");
        local.setCreateTime(LocalDateTime.of(2024, 1, 1, 0, 0));

        Sku remote = sku("A001", "Green Apple", "1.50", null);
        remote.setCreateBy("system");
        remote.setCreateTime(LocalDateTime.of(2026, 9, 16, 0, 0));

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode);

        assertTrue(result.getToInsert().isEmpty());
        assertTrue(result.getToDelete().isEmpty());
        assertEquals(1, result.getToUpdate().size());
        assertEquals("Green Apple", result.getToUpdate().get(0).getName());
        assertEquals(new BigDecimal("1.50"), result.getToUpdate().get(0).getPrice());
        assertEquals(10L, result.getToUpdate().get(0).getId());
        assertEquals(local, result.getChangedItems().get(0).getLocal());
        assertEquals(remote, result.getChangedItems().get(0).getRemote());
    }

    @Test
    void ignoresAuditFieldsWhenDecidingUpdate() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        local.setCreateBy("admin");
        local.setCreateTime(LocalDateTime.of(2024, 1, 1, 0, 0));
        local.setUpdateBy("old");
        local.setUpdateTime(LocalDateTime.of(2024, 2, 1, 0, 0));
        local.setDelFlag(0);
        local.setVersion(3);

        Sku remote = sku("A001", "Apple", "1.00", 99L);
        remote.setCreateBy("system");
        remote.setCreateTime(LocalDateTime.of(2026, 9, 16, 0, 0));
        remote.setUpdateBy("new");
        remote.setUpdateTime(LocalDateTime.of(2026, 9, 16, 8, 0));
        remote.setDelFlag(1);
        remote.setVersion(8);

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode);

        assertFalse(result.hasChanges());
    }

    @Test
    void treatsBigDecimalScaleDifferenceAsEqual() {
        Sku local = sku("A001", "Apple", "1.0", 10L);
        Sku remote = sku("A001", "Apple", "1.00", null);

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode);

        assertFalse(result.hasChanges());
    }

    @Test
    void extraIgnoreFieldsSkipBusinessNoise() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        local.setRemark("old remark");
        Sku remote = sku("A001", "Apple", "1.00", null);
        remote.setRemark("new remark");

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode,
                "remark");

        assertFalse(result.hasChanges());
    }

    @Test
    void annotationIgnoreSkipsMarkedField() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        local.setSyncToken("t1");
        Sku remote = sku("A001", "Apple", "1.00", null);
        remote.setSyncToken("t2");

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode);

        assertFalse(result.hasChanges());
    }

    @Test
    void underscoreIgnoreNameMatchesCamelField() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        local.setRemark("old");
        Sku remote = sku("A001", "Apple", "1.00", null);
        remote.setRemark("new");

        CompareOptions<Sku> options = CompareOptions.<Sku>builder()
                .extraIgnoreFields("remark_text", "REMARK")
                .build();
        // remark_text does not match; REMARK does
        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode,
                options);

        assertFalse(result.hasChanges());
    }

    @Test
    void retainLocalAuditFieldsOnUpdate() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        local.setCreateBy("admin");
        local.setCreateTime(LocalDateTime.of(2024, 1, 1, 8, 0));

        Sku remote = sku("A001", "Green Apple", "1.00", null);
        remote.setCreateBy(null);
        remote.setCreateTime(null);

        CompareOptions<Sku> options = CompareOptions.<Sku>builder()
                .retainLocalFields("createBy", "createTime")
                .build();

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode,
                options);

        Sku updated = result.getToUpdate().get(0);
        assertEquals(10L, updated.getId());
        assertEquals("admin", updated.getCreateBy());
        assertEquals(LocalDateTime.of(2024, 1, 1, 8, 0), updated.getCreateTime());
    }

    @Test
    void compositeKeyMatchesOnMultipleFields() {
        Order local = order(1L, "S1", "OUT-1", "paid", 100L);
        Order remoteSame = order(1L, "S1", "OUT-1", "paid", null);
        Order remoteChanged = order(1L, "S1", "OUT-2", "shipped", null);

        Function<Order, Object> key = ListCompareUtils.compositeKey(Order::getShopId, Order::getOuterNo);

        ListCompareResult<Order> unchanged = ListCompareUtils.compare(
                Collections.singletonList(remoteSame),
                Collections.singletonList(local),
                key);
        assertFalse(unchanged.hasChanges());

        ListCompareResult<Order> changed = ListCompareUtils.compare(
                Collections.singletonList(remoteChanged),
                Collections.singletonList(local),
                key);
        assertEquals(1, changed.getToInsert().size());
        assertEquals(1, changed.getToDelete().size());
    }

    @Test
    void customContentEqualsOverridesReflection() {
        Sku local = sku("A001", "Apple", "1.00", 10L);
        Sku remote = sku("A001", "Orange", "9.99", null);

        CompareOptions<Sku> options = CompareOptions.<Sku>builder()
                .contentEquals((left, right) -> true)
                .build();

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode,
                options);

        assertFalse(result.hasChanges());
    }

    @Test
    void nullAndEmptyInputsProduceEmptyResult() {
        ListCompareResult<Sku> result = ListCompareUtils.compare(null, null, Sku::getSkuCode);
        assertFalse(result.hasChanges());
        assertTrue(result.getToInsert().isEmpty());
        assertTrue(result.getToUpdate().isEmpty());
        assertTrue(result.getToDelete().isEmpty());

        Sku remote = sku("A001", "Apple", "1.00", null);
        ListCompareResult<Sku> insertOnly = ListCompareUtils.compare(
                Arrays.asList(null, remote),
                Collections.emptyList(),
                item -> item == null ? null : item.getSkuCode());
        assertEquals(Collections.singletonList(remote), insertOnly.getToInsert());
    }

    @Test
    void duplicateKeysKeepLastOccurrence() {
        Sku first = sku("A001", "Apple", "1.00", null);
        Sku last = sku("A001", "Green Apple", "1.20", null);
        Sku local = sku("A001", "Apple", "1.00", 7L);

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Arrays.asList(first, last),
                Collections.singletonList(local),
                Sku::getSkuCode);

        assertEquals(1, result.getToUpdate().size());
        assertEquals("Green Apple", result.getToUpdate().get(0).getName());
        assertEquals(7L, result.getToUpdate().get(0).getId());
    }

    @Test
    void canDisableDefaultIgnoreAndDetectIdDifference() {
        Sku local = sku("A001", "Apple", "1.00", 1L);
        Sku remote = sku("A001", "Apple", "1.00", 2L);

        CompareOptions<Sku> options = CompareOptions.<Sku>builder()
                .includeDefaultIgnoreFields(false)
                .fillLocalId(false)
                .build();

        ListCompareResult<Sku> result = ListCompareUtils.compare(
                Collections.singletonList(remote),
                Collections.singletonList(local),
                Sku::getSkuCode,
                options);

        assertEquals(1, result.getToUpdate().size());
        assertEquals(2L, result.getToUpdate().get(0).getId());
    }

    private static Sku sku(String code, String name, String price, Long id) {
        Sku sku = new Sku();
        sku.setId(id);
        sku.setSkuCode(code);
        sku.setName(name);
        sku.setPrice(new BigDecimal(price));
        return sku;
    }

    private static Order order(Long shopId, String shopCode, String outerNo, String status, Long id) {
        Order order = new Order();
        order.setId(id);
        order.setShopId(shopId);
        order.setShopCode(shopCode);
        order.setOuterNo(outerNo);
        order.setStatus(status);
        return order;
    }

    static class BaseEntity {
        private Long id;
        private String createBy;
        private LocalDateTime createTime;
        private String updateBy;
        private LocalDateTime updateTime;
        private Integer delFlag;
        private Integer version;

        public Long getId() {
            return id;
        }

        public void setId(Long id) {
            this.id = id;
        }

        public String getCreateBy() {
            return createBy;
        }

        public void setCreateBy(String createBy) {
            this.createBy = createBy;
        }

        public LocalDateTime getCreateTime() {
            return createTime;
        }

        public void setCreateTime(LocalDateTime createTime) {
            this.createTime = createTime;
        }

        public String getUpdateBy() {
            return updateBy;
        }

        public void setUpdateBy(String updateBy) {
            this.updateBy = updateBy;
        }

        public LocalDateTime getUpdateTime() {
            return updateTime;
        }

        public void setUpdateTime(LocalDateTime updateTime) {
            this.updateTime = updateTime;
        }

        public Integer getDelFlag() {
            return delFlag;
        }

        public void setDelFlag(Integer delFlag) {
            this.delFlag = delFlag;
        }

        public Integer getVersion() {
            return version;
        }

        public void setVersion(Integer version) {
            this.version = version;
        }
    }

    static class Sku extends BaseEntity {
        private String skuCode;
        private String name;
        private BigDecimal price;
        private String remark;
        @DiffIgnore
        private String syncToken;

        public String getSkuCode() {
            return skuCode;
        }

        public void setSkuCode(String skuCode) {
            this.skuCode = skuCode;
        }

        public String getName() {
            return name;
        }

        public void setName(String name) {
            this.name = name;
        }

        public BigDecimal getPrice() {
            return price;
        }

        public void setPrice(BigDecimal price) {
            this.price = price;
        }

        public String getRemark() {
            return remark;
        }

        public void setRemark(String remark) {
            this.remark = remark;
        }

        public String getSyncToken() {
            return syncToken;
        }

        public void setSyncToken(String syncToken) {
            this.syncToken = syncToken;
        }
    }

    static class Order extends BaseEntity {
        private Long shopId;
        private String shopCode;
        private String outerNo;
        private String status;

        public Long getShopId() {
            return shopId;
        }

        public void setShopId(Long shopId) {
            this.shopId = shopId;
        }

        public String getShopCode() {
            return shopCode;
        }

        public void setShopCode(String shopCode) {
            this.shopCode = shopCode;
        }

        public String getOuterNo() {
            return outerNo;
        }

        public void setOuterNo(String outerNo) {
            this.outerNo = outerNo;
        }

        public String getStatus() {
            return status;
        }

        public void setStatus(String status) {
            this.status = status;
        }
    }
}
