export type McpTransportKind="streamable-http"|"stdio";
export interface McpServerConfig{id:string;name:string;enabled:boolean;transport:McpTransportKind;url?:string;command?:string;args?:string[];cwd?:string;headers?:Record<string,string>;env?:Record<string,string>;envVars?:string[];auth?:{bearerTokenEnvVar?:string};capabilities?:Record<string,string>;productionReadOnlyTools?:string[];}
export interface DiscoveredMcpTool{name:string;description?:string;inputSchema?:Record<string,unknown>;capability:string;}
export interface McpServerStatus{id:string;name:string;enabled:boolean;transport:McpTransportKind;status:"disconnected"|"connecting"|"connected"|"error";tools:number;lastConnectedAt?:string;error?:string;}
export interface McpCallContext{environment?:"test"|"staging"|"production"|"unknown";mode:"automatic"|"read_only"|"human_confirmation";authorizedCapabilities?:string[];}
