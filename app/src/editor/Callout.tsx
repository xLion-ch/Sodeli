import { defaultProps } from "@blocknote/core";
import { createReactBlockSpec } from "@blocknote/react";
import { IconAlertTriangle, IconBulb, IconCircleCheck, IconInfoCircle } from "@tabler/icons-react";
import { t } from "../i18n";

/** A callout's kinds, in the order its icon cycles through them, with their colour and icon. */
export const CALLOUT_VARIANTS = ["info", "tip", "success", "warning"] as const;
type Variant = (typeof CALLOUT_VARIANTS)[number];

const LOOK: Record<Variant, { color: string; Icon: typeof IconInfoCircle }> = {
  info: { color: "blue", Icon: IconInfoCircle },
  tip: { color: "yellow", Icon: IconBulb },
  success: { color: "green", Icon: IconCircleCheck },
  warning: { color: "red", Icon: IconAlertTriangle },
};

/**
 * A callout: text set apart in a coloured box with an icon, which BlockNote doesn't have. Clicking the icon switches
 * its kind. In Markdown it becomes a quote (Markdown export).
 */
export const createCallout = createReactBlockSpec(
  {
    type: "callout",
    propSchema: {
      textAlignment: defaultProps.textAlignment,
      textColor: defaultProps.textColor,
      variant: { default: "info", values: CALLOUT_VARIANTS },
    },
    content: "inline",
  },
  {
    // Plain elements, not Mantine's: BlockNote renders blocks outside the MantineProvider, so only the theme's CSS
    // variables reach them.
    render: ({ block, editor, contentRef }) => {
      const variant = block.props.variant;
      const { color, Icon } = LOOK[variant];
      return (
        <div
          data-callout={variant}
          style={{
            display: "flex",
            gap: "var(--mantine-spacing-xs)",
            alignItems: "flex-start",
            width: "100%",
            padding: "6px var(--mantine-spacing-sm)",
            borderRadius: "var(--mantine-radius-md)",
            background: `var(--mantine-color-${color}-light)`,
          }}
        >
          <button
            type="button"
            contentEditable={false}
            aria-label={t("editor.calloutKind")}
            onClick={() => {
              if (!editor.isEditable) return;
              const next = CALLOUT_VARIANTS[(CALLOUT_VARIANTS.indexOf(variant) + 1) % CALLOUT_VARIANTS.length]!;
              editor.updateBlock(block, { props: { variant: next } });
            }}
            style={{
              display: "flex",
              padding: 0,
              marginTop: 3,
              border: 0,
              background: "none",
              cursor: "pointer",
              color: `var(--mantine-color-${color}-light-color)`,
            }}
          >
            <Icon size={18} />
          </button>
          <div ref={contentRef} style={{ flex: 1, minWidth: 0 }} />
        </div>
      );
    },
  },
);
