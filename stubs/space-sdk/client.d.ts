import type { ComponentType, ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
export declare const spaceQueryClient: QueryClient;
export declare const SafeAreaTopScrim: ComponentType<{ children?: ReactNode }>;
export declare function fileToBase64(file: File): Promise<string>;
export declare function createActionClient<T>(): any;
export type ApiRequest<T, K extends keyof T = keyof T> = any;
export type ApiResponse<T, K extends keyof T = keyof T> = any;
