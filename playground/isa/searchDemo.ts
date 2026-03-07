import { cancellableDelay } from "../../src/debug";

// 使用真实的 GitHub API
const GITHUB_API = "https://api.github.com/search/repositories";

// 示例 ISA：搜索演示页
export const SearchDemoISA = {
  "search.query": {
    meta: {
      description: "GitHub 仓库搜索",
      category: "debug" as const,
      resourceIdentifier: () => ["search:query"], // 所有搜索共享一个资源
      priority: 5,
      timeout: 10000, // 10秒超时
    },
    execute: async (payload: { query: string; requestId: string }, context: any) => {
      const startTime = Date.now();

      // 🎯 系统会自动处理取消，用户代码可选使用 signal
      const signal = context.instruction?.abortController?.signal;

      // 在请求前添加随机延迟 (200ms - 2000ms)，模拟网络延迟的不确定性
      const randomDelay = Math.floor(Math.random() * 1800) + 200;
      await cancellableDelay(randomDelay, signal);

      // 调用真实的 GitHub API
      const url = `${GITHUB_API}?q=${encodeURIComponent(payload.query)}&per_page=8&sort=stars`;
      const response = await fetch(url, {
        headers: {
          Accept: "application/vnd.github.v3+json",
        },
        signal, // 传递给 fetch 以支持网络取消
      });

      if (!response.ok) {
        throw new Error(`GitHub API 错误: ${response.status}`);
      }

      const data = await response.json();
      const endTime = Date.now();
      const actualDelay = endTime - startTime;

      // 转换 GitHub API 返回的数据格式
      const results = data.items.map((item: any) => ({
        id: item.id,
        title: item.full_name,
        description: item.description || "无描述",
        stars: item.stargazers_count,
        language: item.language,
        url: item.html_url,
        delay: actualDelay,
      }));

      return {
        query: payload.query,
        requestId: payload.requestId,
        results,
        delay: actualDelay,
        totalCount: data.total_count,
        timestamp: Date.now(),
      };
    },
  },
};





