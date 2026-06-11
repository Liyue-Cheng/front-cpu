/**
 * ISA 指令集类型定义（混合架构版）
 *
 * 支持：
 * 1. 声明式请求配置（单个或多个请求）
 * 2. 自定义执行逻辑
 * 3. 乐观更新
 */

import type { InstructionContext } from "../types";

/**
 * 资源调度策略
 */
export type SchedulingStrategy = "out-of-order" | "serial" | "latest" | "read-write";

/**
 * 资源访问模式
 */
export type ResourceAccessMode = "read" | "write";

/**
 * 资源访问描述
 */
export interface ResourceAccess {
  /** 资源ID */
  id: string;
  /** 访问模式，默认 write */
  mode?: ResourceAccessMode;
}

/**
 * 资源标识提取函数
 * - 兼容旧格式：string[]
 * - 新格式：{ id, mode }[]
 *
 * **契约：必须是纯函数**——只依赖 payload，不读外部状态、不依赖时间。
 * 库对每条指令全生命周期只调用一次并缓存结果（调度登记、锁释放、完成通知
 * 共用同一份），非纯实现不会导致锁泄漏，但其"变化的返回值"会被忽略。
 * 提取函数抛错按"无资源"处理（该指令不参与任何调度约束）。
 */
export type ResourceIdentifier<TPayload = any> = (
  payload: TPayload
) => Array<string | ResourceAccess>;

/**
 * 指令元数据
 */
export interface InstructionMeta {
  /** 指令描述 */
  description: string;
  /** 指令分类 */
  category: "debug" | "task" | "schedule" | "system" | "area";
  /** 资源标识符提取函数 */
  resourceIdentifier: ResourceIdentifier;
  /** 优先级 (0-10) */
  priority: number;
  /** 超时时间 (ms) */
  timeout?: number;
  /**
   * 指令级别的调度策略（可选）
   * 如果指定，会覆盖资源级别和全局默认策略
   */
  schedulingStrategy?: SchedulingStrategy;
}

/**
 * HTTP 请求方法
 */
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * 单个 HTTP 请求配置
 */
export interface RequestConfig<TPayload = any> {
  method: HttpMethod;
  url: string | ((payload: TPayload) => string);
  body?: (payload: TPayload) => any;
  headers?: Record<string, string>;
}

/**
 * 多个 HTTP 请求配置
 */
export interface MultiRequestConfig<TPayload = any> {
  /** 请求列表 */
  requests: Array<RequestConfig<TPayload>>;
  /** 执行模式：parallel（并发）或 sequential（串行） */
  mode: "parallel" | "sequential";
  /** 合并多个请求的结果（可选） */
  combineResults?: (results: any[]) => any;
}

/**
 * 乐观更新快照
 */
export interface OptimisticSnapshot {
  [key: string]: any;
}

/**
 * 乐观更新配置
 */
export interface OptimisticConfig<TPayload = any> {
  /** 是否启用乐观更新 */
  enabled: boolean;
  /** 应用乐观更新，返回快照用于回滚 */
  apply: (payload: TPayload, context: InstructionContext) => OptimisticSnapshot;
  /** 回滚乐观更新 */
  rollback: (snapshot: OptimisticSnapshot) => void;
}

/**
 * 指令定义（混合架构）
 *
 * 两种方式（互斥）：
 * 1. 声明式：配置 `request`（单个或多个）+ `commit`
 * 2. 自定义：配置 `execute` + `commit`
 */
export interface InstructionDefinition<TPayload = any, TResult = any> {
  /** 指令元数据 */
  meta: InstructionMeta;

  // ==================== 声明式配置（推荐，80% 场景） ====================

  /**
   * 使用已注册的 executor 执行（registerExecutor / PipelineConfig.executors）。
   * 任意 transport（IPC、WebSocket、…）都能拿到与 request 同级的声明式体验。
   *
   * 三选一，优先级：executor > request > execute。
   */
  executor?: string;

  /**
   * executor 专属配置，库不解释、原样透传——结构由对应 executor 定义。
   */
  config?: unknown;

  /**
   * HTTP 请求配置（概念上是内置的 HTTP executor）
   * - 单个请求：RequestConfig
   * - 多个请求：MultiRequestConfig（支持并发/串行）
   */
  request?: RequestConfig<TPayload> | MultiRequestConfig<TPayload>;

  /**
   * 乐观更新配置（可选）
   */
  optimistic?: OptimisticConfig<TPayload>;

  // ==================== 自定义执行（灵活，20% 场景） ====================

  /**
   * 前置验证（可选）
   */
  validate?: (
    payload: TPayload,
    context: InstructionContext
  ) => Promise<boolean>;

  /**
   * 自定义执行逻辑（与 `request` 互斥）
   *
   * 适用场景：
   * - 复杂的条件逻辑
   * - 需要在请求间传递数据
   * - 需要与旧系统集成
   *
   * **取消是协作式的**：指令被取消/超时时库只保证"结果被丢弃、promise 被
   * reject"——你的代码是否真正停止副作用，取决于是否检查
   * `(context as any).instruction.abortController.signal`。
   * 不检查 signal 的 execute 在取消后会继续跑完（僵尸执行），写盘/提交类
   * 操作的副作用仍会发生。声明式 `request` 已自动接入 signal，无需关心。
   */
  execute?: (
    payload: TPayload,
    context: InstructionContext
  ) => Promise<TResult>;

  /**
   * 提交结果（写回阶段调用）
   *
   * 用于处理执行结果，如更新 Store
   * @param result 执行结果
   * @param payload 指令负载
   * @param context 指令上下文
   * @param optimisticSnapshot 乐观更新快照（如果有）
   */
  commit?: (
    result: TResult,
    payload: TPayload,
    context: InstructionContext,
    optimisticSnapshot?: any
  ) => Promise<void>;
}

/**
 * ISA 定义类型
 */
export type ISADefinition = Record<string, InstructionDefinition>;
