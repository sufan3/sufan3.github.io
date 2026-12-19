---
title: 分块入门：从区间求和到区间加
date: 2026-12-15 20:30
tags: [算法, 数据结构, 分块]
summary: 分块是最朴素也最好写的「根号数据结构」，适合在考场上快速拿到部分分，也适合用来理解更复杂的数据结构。
---

## 为什么需要分块

线段树、树状数组能做的事，分块基本都能做，而且**代码短、好写、不容易写挂**。它的代价是复杂度多一个 $\sqrt{n}$：单次操作 $O(\sqrt{n})$，$n = 10^5$ 时大约是 $3 \times 10^2 \times$ 常数，完全跑得动。

分块的核心思想只有一句话：**把序列切成若干块，整块打标记，零散元素暴力**。

## 结构

设序列长度为 $n$，块长为 $S$，那么一共有 $\left\lceil \dfrac{n}{S}\right\rceil$ 块。通常取 $S = \left\lceil \sqrt{n} \right\rceil$。

对每个位置 $i$，我们记：

$$
\text{belong}(i) = \left\lfloor \frac{i - 1}{S} \right\rfloor + 1
$$

块内维护一个整体的加法标记 $\text{tag}$，以及块内元素的和 $\text{sum}$。

:::info[一个重要细节]
`tag` 只影响**已经存在的元素**。当我们对单个元素 $a_i$ 做修改时，必须先把它的值调整成「真实值」，也就是 `a[i] + tag[belong[i]]`，否则下次整体加的时候会重复计算。
:::

## 区间加、区间求和

对区间 $[l, r]$ 操作，分成三段处理：

1. 左端零散部分：暴力修改 $\text{a}_i$，同时更新所在块的 $\text{sum}$；
2. 中间整块部分：直接给块的 $\text{tag}$ 加 $v$，并让 $\text{sum}$ 加上 $v \times \text{len}$；
3. 右端零散部分：同第 1 步。

```cpp line-numbers lines=12-20
#include <bits/stdc++.h>
using namespace std;

const int N = 1e5 + 5;

int n, m, S, cnt;
long long a[N], sum[N], tag[N];
int belong[N], L[N], R[N];

void build() {
    S = sqrt(n);
    cnt = (n + S - 1) / S;
    for (int i = 1; i <= cnt; i++) {
        L[i] = (i - 1) * S + 1;
        R[i] = min(n, i * S);
        for (int j = L[i]; j <= R[i]; j++) {
            belong[j] = i;
            sum[i] += a[j];
        }
    }
}

void add(int l, int r, long long v) {
    if (belong[l] == belong[r]) {
        for (int i = l; i <= r; i++) a[i] += v, sum[belong[i]] += v;
        return;
    }
    for (int i = l; i <= R[belong[l]]; i++) a[i] += v, sum[belong[i]] += v;
    for (int i = L[belong[r]]; i <= r; i++) a[i] += v, sum[belong[i]] += v;
    for (int b = belong[l] + 1; b <= belong[r] - 1; b++) {
        tag[b] += v;
        sum[b] += v * (R[b] - L[b] + 1);
    }
}

long long query(int l, int r) {
    long long res = 0;
    if (belong[l] == belong[r]) {
        for (int i = l; i <= r; i++) res += a[i] + tag[belong[i]];
        return res;
    }
    for (int i = l; i <= R[belong[l]]; i++) res += a[i] + tag[belong[i]];
    for (int i = L[belong[r]]; i <= r; i++) res += a[i] + tag[belong[i]];
    for (int b = belong[l] + 1; b <= belong[r] - 1; b++) res += sum[b];
    return res;
}

int main() {
    scanf("%d%d", &n, &m);
    for (int i = 1; i <= n; i++) scanf("%lld", &a[i]);
    build();
    while (m--) {
        int op, l, r;
        long long v;
        scanf("%d%d%d", &op, &l, &r);
        if (op == 1) {
            scanf("%lld", &v);
            add(l, r, v);
        } else {
            printf("%lld\n", query(l, r));
        }
    }
    return 0;
}
```

## 复杂度

单次操作最多碰两个零散块（$O(S)$）和中间若干个整块（$O(n/S)$），所以单次复杂度是

$$
O\!\left(S + \frac{n}{S}\right) \ge O\!\left(2\sqrt{n}\right)
$$

取 $S = \sqrt{n}$ 时最优。下表是不同 $n$ 下的实际块长：

| $n$ | $S \approx \sqrt{n}$ | 单次操作量级 |
|:---|---:|---:|
| $10^4$ | $100$ | $2 \times 10^2$ |
| $10^5$ | $317$ | $6.3 \times 10^2$ |
| $10^6$ | $1000$ | $2 \times 10^3$ |

:::success[什么时候该用分块]
- 操作复杂到线段树合并信息很痛苦（比如区间众数、区间逆序对）；
- 需要强制在线，莫队做不了；
- 考场上时间不够，想先拿 $O(n\sqrt{n})$ 的分数。
:::

## 小结

分块的优点从来不是复杂度，而是「想到就能写出来」。真正难的不是分块本身，是**块内要维护什么信息**。

下一篇打算写分块套莫队，也就是带修的区间查询。
