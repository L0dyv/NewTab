// Unified type definitions for QuickLinks and Groups

export interface QuickLink {
    id: string;
    name: string;
    url: string;
    icon?: string;
    enabled?: boolean;
    groupId?: string;
    pinnedInPopup?: boolean;
    pinnedAt?: number;
}

export interface QuickLinkGroup {
    id: string;
    name: string;
    order: number;
    icon?: string;
    collapsed?: boolean;
}

export const UNGROUPED_ID = '__ungrouped__';
