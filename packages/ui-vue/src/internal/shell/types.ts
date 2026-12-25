/** One entry of the drawer's menu. */
export interface DrawerItem {
    to: string;
    icon: string;
    label: string;
    exact?: boolean;
}

/** Entries that belong together. Without a title they stand in the menu as they are. */
export interface DrawerSection {
    title: string | null;
    items: DrawerItem[];
}
