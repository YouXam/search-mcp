#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// 定义 Coze API 配置
const COZE_API_BASE = "https://api.coze.com/v1/workflow/run";
const DEFAULT_WORKFLOW_ID = "7515824930249211922";

// 创建服务器实例
const server = new McpServer({
  name: "search-mcp",
  version: "1.0.0",
  capabilities: {
    resources: {},
    tools: {},
  },
});

// 从环境变量或设置文件读取 token
function getAuthToken(): string {
  const token = process.env.COZE_TOKEN;
  if (!token) {
    throw new Error("COZE_TOKEN environment variable is required");
  }
  return token;
}

// Coze API 请求函数
async function makeCozeRequest(
  query: string,
  num: number = 5,
  start: number = 0,
  workflowId: string = DEFAULT_WORKFLOW_ID,
): Promise<any> {
  const token = getAuthToken();

  // 清理查询字符串，移除特殊字符如 \n
  const cleanQuery = query.replace(/[\n\r\t]/g, " ").trim();

  const requestBody = {
    parameters: {
      query: cleanQuery,
      num: num,
      start: start,
    },
    workflow_id: workflowId,
  };

  try {
    const response = await fetch(COZE_API_BASE, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      throw new Error(
        `HTTP error! status: ${response.status}, statusText: ${response.statusText}`,
      );
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Error making Coze API request:", error);
    throw error;
  }
}

// 格式化搜索结果
function formatSearchResults(data: any): string {
  try {
    // 根据实际返回的数据结构进行调整
    if (data.code === 0 && data.data) {
      // data.data 是一个字符串，需要解析为 JSON
      const parsedData =
        typeof data.data === "string" ? JSON.parse(data.data) : data.data;

      if (parsedData.output && parsedData.output.organic_results) {
        const results = parsedData.output.organic_results;

        if (Array.isArray(results) && results.length > 0) {
          return results
            .map((result: any, index: number) => {
              const link = result.link || "No link";
              const snippet = result.snippet || "No description";

              // 从链接中提取域名作为标题
              let title = "No title";
              if (result.title) {
                title = result.title;
              } else if (link && link !== "No link") {
                try {
                  const url = new URL(link);
                  title = url.hostname.replace("www.", "");
                } catch {
                  title = link.split("/")[2] || link;
                }
              }

              // 清理和格式化描述文本
              const cleanSnippet = snippet
                .replace(/\\\\/g, "")
                .replace(/\s+/g, " ")
                .trim();

              return `${index + 1}. **${title}**
Link: ${link}
Description: ${cleanSnippet.substring(0, 300)}${cleanSnippet.length > 300 ? "..." : ""}

`;
            })
            .join("");
        } else {
          return "No search results found.";
        }
      }

      // 如果没有搜索结果，显示完整的响应结构
      return `Search completed.\n\nParsed Response:\n${JSON.stringify(parsedData, null, 2)}`;
    } else {
      return `Search failed. Raw response: ${JSON.stringify(data, null, 2)}`;
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return `Error formatting results: ${errorMessage}\nRaw data: ${JSON.stringify(data, null, 2)}`;
  }
}

// 注册搜索工具
server.tool(
  "web_search",
  "Search the web for information using Coze API",
  {
    query: z
      .string()
      .describe(
        "Content that users want to search for, such as 'weather', 'current events', etc. Special characters like \\n will be automatically cleaned.",
      ),
    num: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(5)
      .describe("Maximum number of results to return (default: 5, max: 100)"),
    start: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        "Result offset for pagination (default: 0, e.g., 0 for first page, 10 for second page)",
      ),
  },
  async ({ query, num = 5, start = 0 }) => {
    try {
      console.error(
        `Searching for: "${query}" with num=${num}, start=${start}`,
      );

      const data = await makeCozeRequest(query, num, start);
      const formattedResults = formatSearchResults(data);

      return {
        content: [
          {
            type: "text",
            text: formattedResults,
          },
        ],
      };
    } catch (error) {
      const errorMessage = `Search failed: ${error instanceof Error ? error.message : String(error)}`;
      console.error(errorMessage);

      return {
        content: [
          {
            type: "text",
            text: errorMessage,
          },
        ],
      };
    }
  },
);

// 搜索参数预设工具
server.tool(
  "quick_search",
  "Quick search with predefined parameters for common use cases",
  {
    query: z.string().describe("Search query"),
    preset: z
      .enum(["quick", "detailed", "research"])
      .default("quick")
      .describe(
        "Search preset: quick (3 results), detailed (10 results), research (20 results)",
      ),
  },
  async ({ query, preset = "quick" }) => {
    const presets = {
      quick: { num: 3, start: 0 },
      detailed: { num: 10, start: 0 },
      research: { num: 20, start: 0 },
    };

    const params = presets[preset];

    try {
      console.error(
        `Quick search "${preset}" for: "${query}" with ${params.num} results`,
      );

      const data = await makeCozeRequest(query, params.num, params.start);
      const formattedResults = formatSearchResults(data);

      return {
        content: [
          {
            type: "text",
            text: `Search Results (${preset} mode):\n\n${formattedResults}`,
          },
        ],
      };
    } catch (error) {
      const errorMessage = `Quick search failed: ${error instanceof Error ? error.message : String(error)}`;
      console.error(errorMessage);

      return {
        content: [
          {
            type: "text",
            text: errorMessage,
          },
        ],
      };
    }
  },
);

// 主函数
async function main() {
  try {
    // 检查环境变量
    if (!process.env.COZE_TOKEN) {
      console.error(
        "Warning: COZE_TOKEN environment variable not set. Please set it before using the search functionality.",
      );
    }

    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Search MCP Server running on stdio");
  } catch (error) {
    console.error("Fatal error in main():", error);
    process.exit(1);
  }
}

// 错误处理
process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  process.exit(1);
});

// 启动服务器
main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
