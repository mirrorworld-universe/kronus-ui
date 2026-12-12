// Kronus theme for Nuxt UI. The colours are defined in assets/css/main.css; this maps them to Nuxt
// UI's roles and tunes the components that carry most of the interface.
export default defineAppConfig({
  toaster: {
    position: "bottom-right" as const,
    expand: false,
  },
  ui: {
    colors: {
      primary: "intaglio",
      secondary: "steel",
      success: "intaglio",
      info: "steel",
      warning: "brass",
      error: "cinnabar",
      neutral: "graphite",
    },
    button: {
      slots: {
        base: "font-medium",
      },
    },
    badge: {
      slots: {
        base: "font-medium rounded-sm",
      },
    },
    card: {
      slots: {
        root: "rounded-lg",
        header: "px-4 py-3 sm:px-5",
        body: "p-4 sm:p-5",
        footer: "px-4 py-3 sm:px-5",
      },
    },
    alert: {
      slots: {
        root: "rounded-md p-3.5 gap-3",
        title: "text-sm font-semibold",
        description: "text-sm",
        icon: "size-[1.125rem] mt-px",
      },
      // Warnings are read in full, so their text stays in the body colour and only the icon and
      // the rule take the brass.
      compoundVariants: [{
        color: "warning" as const,
        variant: "subtle" as const,
        class: {
          root: "bg-warning/8 text-default ring-warning/30",
          title: "text-highlighted",
          icon: "text-warning",
        },
      }, {
        color: "neutral" as const,
        variant: "subtle" as const,
        class: {
          root: "bg-muted text-default",
          title: "text-highlighted",
          icon: "text-muted",
        },
      }],
    },
    table: {
      slots: {
        th: "px-4 py-2.5 text-xs font-medium text-muted text-start border-b border-default",
        td: "px-4 py-3 text-sm text-default whitespace-nowrap",
        tbody: "divide-y divide-default [&>tr]:data-[selectable=true]:hover:bg-elevated/50",
        separator: "hidden",
        empty: "py-10 text-center text-sm text-muted",
      },
    },
    navigationMenu: {
      slots: {
        link: "text-sm before:rounded-md",
        linkLeadingIcon: "size-[1.125rem]",
        linkTrailingBadge: "font-medium",
        childLink: "before:rounded-md",
      },
      compoundVariants: [{
        orientation: "vertical" as const,
        active: true,
        color: "primary" as const,
        class: {
          link: "text-highlighted before:bg-elevated",
          linkLeadingIcon: "text-primary",
        },
      }, {
        orientation: "vertical" as const,
        active: false,
        class: {
          link: "text-toned",
          linkLeadingIcon: "text-dimmed",
        },
      }],
    },
    dashboardNavbar: {
      slots: {
        root: "bg-default/90 backdrop-blur",
        title: "font-semibold text-highlighted [font-stretch:112.5%]",
      },
    },
    dashboardPanel: {
      slots: {
        root: "bg-default",
        body: "p-4 sm:px-8 sm:py-7",
      },
    },
    dashboardSidebar: {
      slots: {
        root: "bg-(--k-ground)",
        body: "gap-5",
      },
    },
    formField: {
      slots: {
        label: "font-medium text-toned",
        help: "text-muted",
      },
    },
    input: {
      slots: {
        base: "rounded-md",
      },
    },
    modal: {
      slots: {
        content: "rounded-xl",
        title: "font-semibold text-highlighted [font-stretch:112.5%]",
      },
    },
    tooltip: {
      slots: {
        content: "rounded-sm",
      },
    },
  },
});
