---
title: 洛谷 Markdown 全语法演示
date: 2026-12-18 22:10
tags: [洛谷, Markdown, 排版]
summary: 把洛谷主站的扩展语法在本站跑一遍：折叠框、表格合并、Tuack 表、居中与居右、代码行号与指定行高亮、KaTeX 宏定义。
---

本站的渲染完全对齐[《洛谷 Markdown 格式手册》](https://help.luogu.com.cn/rules/academic/handbook/markdown)：基础语法遵循 CommonMark 与 GFM，洛谷独有的扩展语法也一并实现。这一篇既是说明，也是渲染器的自检页面。

## 段落与换行

洛谷的规则是：**两个段落之间必须空一行**。如果不空行，它们会被并成同一段。

行末敲两个空格可以在段落内部换行，  
比如这一句和上一句其实属于同一段。

行末打一个反斜线也行。\
比如这一行。

## 标题

一到六级标题都用 `#` 开头，`#` 和文字之间要有空格。标题会自动生成锚点，右侧目录就是靠它生成的。

### 这是三级标题

#### 这是四级标题

## 强调与转义

**加粗**、*斜体*、~~删除线~~，也可以组合使用：***又粗又斜***。

星号本身可以这样转义：\*这不是斜体\*。

注意洛谷**不支持** `==高亮==` 语法（那是很多第三方渲染器的功能），所以本站也不支持。

## 代码块

没写语言时，洛谷会按 C++ 高亮，这里保持一致：

```
#include <bits/stdc++.h>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a + b << endl;
    return 0;
}
```

显示行号，在语言后面加 `line-numbers`：

```cpp line-numbers
#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    long long a, b;
    cin >> a >> b;
    cout << a + b << '\n';
    return 0;
}
```

指定高亮范围用 `lines=6-8`，两个参数可以叠加使用：

```cpp line-numbers lines=6-8
#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    long long a, b;
    cin >> a >> b;
    cout << a + b << '\n';
    return 0;
}
```

其他语言也支持，比如 Pascal：

```pascal
var a, b: longint;
begin
  readln(a, b);
  writeln(a + b);
end.
```

## 表格

用 `|` 分列，第二行用 `:` 控制对齐：

| 算法 | 时间复杂度 | 空间复杂度 |
|:---|:---:|---:|
| 暴力枚举 | $O(n^2)$ | $O(1)$ |
| 二分查找 | $O(\log n)$ | $O(1)$ |
| 树状数组 | $O(\log n)$ | $O(n)$ |

### 表格合并

`^` 表示向上合并单元格，`<` 表示向左合并。合并标记必须是单元格里唯一的内容。

| 标题 1 | 标题 2 | 标题 3 | 标题 4 |
|:-:|:-:|:-:|:-:|
| 1 | $\le 10$ | $\le 10$ | 无 |
| 2 | ^ | ^ | 无 |
| 3 | ^ | ^ | 无 |
| 4 | $\le 3\times 10^5$ | ^ | 无 |
| 5 | ^ | ^ | 无 |
| 6 | ^ | $\le 3\times 10^5$ | 无 |
| 7 | ^ | ^ | 无 |
| 8 | ^ | ^ | 无 |
| 9 | ^ | 跨列合并 1 | < |
| 10 | 跨列合并 2 | < | 无 |

## 更像 Tuack 的表格

`::cute-table{tuack}` 会把它后面的表格变成三线表，并且可以和上面的合并语法一起用：

::cute-table{tuack}
| 测试点编号 | $n, m \leq$ | $k \leq$ | 特殊性质 |
| :-: | :-: | :-: | :-: |
| $1, 2$ | $6$ | $6$ | C |
| $3 \sim 5$ | $10^3$ | $10^3$ | ^ |
| $6 \sim 8$ | $5 \times 10^4$ | $10^2$ | 无 |
| $9, 10$ | $10^5$ | $10^5$ | AB |
| $11, 12$ | ^ | ^ | A |
| $13 \sim 15$ | ^ | ^ | C |
| $16 \sim 18$ | ^ | ^ | 无 |
| $19, 20$ | $3 \times 10^5$ | $2.5 \times 10^5$ | ^ |

## 居中与居右

:::align{center}
**这一段是居中的。**

图片也可以一起居中。
:::

:::align{right}
*这一段靠右对齐。*
:::

## 引言

:::epigraph[——某位不愿透露姓名的选手]
代码写得越短，debug 的时间就越长。
:::

## 折叠框

四种颜色各来一个，标题里还能放公式：

:::info[提示]
这是一个默认收起的提示框。
:::

:::info[默认展开]{open}
标题后面加上 `{open}`，打开页面时它就是展开状态。
:::

:::success[$$\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$$]
数学公式同样可以出现在标题上。
:::

:::warning[注意]
提交之前记得检查 `freopen` 有没有注释掉。
:::

:::error[错误]
`Segmentation fault` 通常不是评测机的问题。
:::

折叠框可以嵌套，规则是最深层用三个 `:`，每往外一层多一个 `:`。先看源码：

````markdown
:::::warning[外层]
::::info[中层]
:::success[内层]
嵌套结束
:::
::::
:::::
````

渲染效果：

:::::warning[外层]
::::info[中层]
:::success[内层]
嵌套结束，颜色还能一层层换回来。
:::
::::
:::::

## 数学公式

行内公式用单个美元符号包起来，比如欧拉筛的复杂度是 $O(n)$，Dijkstra 用堆优化以后是 $O(m \log m)$。

行间公式用两个美元符号，独立成行并居中：

$$
T(n) = 2T\!\left(\frac{n}{2}\right) + O(n) = O(n \log n)
$$

多行推导用 `aligned` 环境：

$$
\begin{aligned}
\sum_{i=1}^{n} i &= 1 + 2 + \cdots + n \\
&= \frac{n(n+1)}{2}
\end{aligned}
$$

分段函数用 `cases`：

$$
f(n) = \begin{cases}
1, & n = 1 \\
f(n-1) + n, & n > 1
\end{cases}
$$

洛谷支持在正文里用 `\newcommand` 定义宏，后面全局可用。先定义：

$$
\newcommand{\R}{\mathbb{R}}
\newcommand{\eps}{\varepsilon}
$$

然后就能直接写 $\R^n$ 和 $\eps$-近似了。这对题解里反复出现的符号很省事。

## 插入 Bilibili 视频

洛谷可以用图片语法插入 B 站视频，本站同样支持，会自动换成播放器：

![洛谷宣传视频](https://www.bilibili.com/video/BV1GJ411x7h7)

## 和洛谷保持一致的地方

洛谷为了安全，**不解析原始 HTML 标签**。所以下面这行会原样显示成文本，而不是真的变成一个红色的块：

`<span style="color:red">我不会变红</span>`

这一点和很多 Markdown 编辑器不同，但既然要求以主站为准，那就按主站来。
