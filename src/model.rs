//! Shared report types for scans and governance output.

use std::collections::BTreeMap;
use std::fmt::Display;
use std::path::PathBuf;

use serde::Serialize;

/// Current JSON schema version for [`WorkspaceReport`].
pub const WORKSPACE_REPORT_SCHEMA_VERSION: u32 = 4;

/// How a UI component binding was discovered in source.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DefinitionKind {
    Function,
    Class,
    ConstArrow,
    ConstFunction,
    WrappedComponent,
    ExportDefault,
    ExportDefaultAnonymous,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComponentDefinition {
    pub name: String,
    pub kind: DefinitionKind,
    pub line: u32,
    /// Props destructured from the first parameter of this component function, if detectable.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub declared_props: Vec<String>,
    /// CVA / static variant option keys per prop (for playground select controls).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub declared_prop_options: BTreeMap<String, Vec<String>>,
    /// Default variant values from CVA `defaultVariants`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub declared_prop_defaults: BTreeMap<String, String>,
    /// Resolved `VariantProps<typeof binding>` CVA binding name, when present.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cva_binding_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JsxUsage {
    /// Fully-qualified JSX name, e.g. `Card` or `Stack.Item`.
    pub component: String,
    pub line: u32,
    /// Prop names passed at this call site.
    pub props: Vec<String>,
    /// Statically-known literal prop values (e.g. `size="sm"`, `disabled`, `rows={3}`).
    ///
    /// Non-literal expressions are intentionally omitted.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub prop_values: BTreeMap<String, String>,
    /// Sanitized JSX subtree captured at this call site (composition sites only).
    ///
    /// Used to pick a representative `example_tree` for playground specs; never
    /// emitted per-usage in the JSON report.
    #[serde(skip)]
    pub example_tree: Option<ExampleNode>,
}

/// Statically-known literal prop value inside an [`ExampleNode`].
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
pub enum ExampleValue {
    String(String),
    Number(f64),
    Bool(bool),
}

/// Data-only JSX subtree serialized from a real call site.
///
/// Dynamic expressions are sanitized at capture time (loops unrolled, ternary
/// branches picked, non-literal expressions replaced with placeholders) so the
/// dashboard can safely replay the tree with `createElement`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ExampleNode {
    Element {
        /// JSX name as written (`Breadcrumb`, `Stack.Item`, or intrinsic `nav`).
        name: String,
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        props: BTreeMap<String, ExampleValue>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        children: Vec<ExampleNode>,
    },
    Text {
        value: String,
    },
    /// Dynamic `{expr}` child replaced with a readable hint (`item.title` → "Title").
    Placeholder {
        hint: String,
    },
}

#[derive(Debug, Clone, Serialize)]
pub struct LintFinding {
    pub rule_id: String,
    pub message: String,
    pub path: PathBuf,
    pub line: Option<u32>,
    pub severity: Severity,
    /// Prop combo label when the finding applies to a specific CVA variant matrix entry.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant_label: Option<String>,
}

impl LintFinding {
    pub fn new(
        rule_id: impl Into<String>,
        path: PathBuf,
        line: Option<u32>,
        severity: Severity,
        message: impl Into<String>,
    ) -> Self {
        Self {
            rule_id: rule_id.into(),
            message: message.into(),
            path,
            line,
            severity,
            variant_label: None,
        }
    }

    pub fn with_variant_label(mut self, label: impl Into<String>) -> Self {
        self.variant_label = Some(label.into());
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Error,
    Warning,
    Info,
}

/// Source of a extracted Tailwind/class string.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ClassStringKind {
    JsxAttr,
    ClassHelper,
    VueTemplate,
    /// `cva("base", { variants: { …: "…" } })` class literals.
    Cva,
}

#[derive(Debug, Clone, Serialize)]
pub struct ClassStringFragment {
    pub line: u32,
    pub text: String,
    pub kind: ClassStringKind,
}

#[derive(Debug, Clone, Serialize)]
pub struct StringLiteralFragment {
    pub line: u32,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct StyleValueFragment {
    pub line: u32,
    pub property: String,
    pub value: String,
}

/// AST-derived fragments for token/class rules (not emitted in JSON reports).
#[derive(Debug, Clone, Default)]
pub struct AstExtracts {
    pub class_strings: Vec<ClassStringFragment>,
    pub string_literals: Vec<StringLiteralFragment>,
    pub style_values: Vec<StyleValueFragment>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileScan {
    pub path: PathBuf,
    pub definitions: Vec<ComponentDefinition>,
    /// Per-file JSX usages; rolled up into `usage_by_component` and not emitted in JSON.
    #[serde(skip)]
    pub usages: Vec<JsxUsage>,
    pub parse_errors: Vec<String>,
    /// Per-file rule violations; merged into top-level `findings` and not emitted in JSON.
    #[serde(skip)]
    pub findings: Vec<LintFinding>,
    /// Class strings and literals from Oxc (and Vue template heuristics); workspace rules only.
    #[serde(skip)]
    pub ast_extracts: AstExtracts,
}

impl FileScan {
    fn with_errors(path: PathBuf, parse_errors: Vec<String>) -> Self {
        Self {
            path,
            definitions: Vec::new(),
            usages: Vec::new(),
            parse_errors,
            findings: Vec::new(),
            ast_extracts: AstExtracts::default(),
        }
    }

    pub fn empty(path: PathBuf) -> Self {
        Self::with_errors(path, Vec::new())
    }

    pub fn read_error(path: PathBuf, err: impl Display) -> Self {
        let msg = format!("dslinter: could not read `{}`: {err}", path.display());
        Self::with_errors(path, vec![msg])
    }

    pub fn unsupported_ext(path: PathBuf, ext: &str) -> Self {
        Self::with_errors(
            path,
            vec![format!("dslinter: unsupported extension `{ext}`")],
        )
    }
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct GovernanceScores {
    /// Overall composite (0–100).
    pub design_system_health: u8,
    pub ux_consistency: u8,
    pub accessibility: u8,
    pub maintainability: u8,
    /// CSS / known_tokens adoption percentage when measurable (omitted from JSON when null).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token_adoption: Option<u8>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DuplicateComponent {
    pub name: String,
    pub locations: Vec<PathBuf>,
}

/// One call-site where a component is referenced.
#[derive(Debug, Clone, Serialize)]
pub struct UsageLocation {
    pub path: PathBuf,
    pub line: u32,
    /// Props passed at this particular call site.
    pub props: Vec<String>,
    /// Statically-known literal prop values at this call site.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub prop_values: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UsageSummary {
    pub component: String,
    pub reference_count: u32,
    pub file_count: usize,
    /// Largest number of props observed on a single reference (variant / API surface signal).
    pub max_props_on_single_use: usize,
    pub files: Vec<PathBuf>,
    /// How many call-sites pass each named prop (sorted key for deterministic JSON output).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub prop_frequencies: BTreeMap<String, u32>,
    /// How many call-sites pass each literal value for each prop.
    ///
    /// Example: `size` → { "sm": 12, "md": 3 }
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub prop_value_frequencies: BTreeMap<String, BTreeMap<String, u32>>,
    /// Every individual call-site with its file, line, and passed props.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub usage_locations: Vec<UsageLocation>,
}

/// Dashboard playground row from scan (all TSX/JSX under the repo when `playground_groups` is unset).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CssTokenCategory {
    Color,
    Spacing,
    Radius,
    Typography,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CssTokenScope {
    Theme,
    Root,
    Selector,
}

#[derive(Debug, Clone, Serialize)]
pub struct CssTokenDefinition {
    pub name: String,
    pub value: String,
    pub category: CssTokenCategory,
    pub scope: CssTokenScope,
    pub path: PathBuf,
    pub line: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct CssTokenUsage {
    pub name: String,
    pub reference_count: u32,
    pub file_count: u32,
    pub files: Vec<PathBuf>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub usage_locations: Vec<UsageLocation>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CssTokenSummary {
    pub definitions: Vec<CssTokenDefinition>,
    pub usage_by_token: Vec<CssTokenUsage>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unused_tokens: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TokenCandidateKind {
    /// Hex / `rgb()` literal anywhere in component source.
    Color,
    /// Tailwind arbitrary value (`w-[13px]`, `[mask-type:alpha]`).
    ArbitraryClass,
    /// Inline `style` declaration (`padding: 13px`).
    InlineStyle,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct SourceLocation {
    pub path: PathBuf,
    pub line: u32,
}

/// A repeated hardcoded value that could become (or already matches) a design token.
#[derive(Debug, Clone, Serialize)]
pub struct TokenCandidate {
    pub kind: TokenCandidateKind,
    /// Normalized value: `#ff0066`, `w-[13px]`, `padding: 13px`.
    pub value: String,
    pub category: CssTokenCategory,
    pub reference_count: u32,
    pub file_count: u32,
    pub files: Vec<PathBuf>,
    /// First few call sites (capped).
    pub locations: Vec<SourceLocation>,
    /// Existing token / scale utility with the same value — use it instead.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_instead: Option<String>,
    /// Proposed new CSS variable name when no existing token matches.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggested_token: Option<String>,
    /// True when the value repeats enough to be worth tokenizing.
    pub recommended: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct TokenCandidateSummary {
    pub colors: Vec<TokenCandidate>,
    pub arbitrary_classes: Vec<TokenCandidate>,
    pub inline_styles: Vec<TokenCandidate>,
}

impl TokenCandidateSummary {
    pub fn is_empty(&self) -> bool {
        self.colors.is_empty() && self.arbitrary_classes.is_empty() && self.inline_styles.is_empty()
    }
}

/// A real component export reachable through the preview's local source dependencies.
#[derive(Debug, Clone, Serialize)]
pub struct ProviderCandidate {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
    pub id: String,
    pub name: String,
    pub rel_path: String,
    pub export_name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlaygroundSpec {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub provider_candidates: Vec<ProviderCandidate>,
    /// Stable id (file stem), used in URLs / sidebar.
    pub id: String,
    /// Named export to render (`Card` when file stem is `DuplicateCardA`, etc.).
    pub export_name: String,
    /// Path relative to workspace root, slash-separated.
    pub rel_path: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub declared_props: Vec<String>,
    /// Simplified TS kinds per prop (`boolean` \| `string` \| `number` \| `unknown`), when tooling fills them.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub declared_prop_kinds: BTreeMap<String, String>,
    /// CVA variant option keys per prop (dashboard renders as `<Select>`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub declared_prop_options: BTreeMap<String, Vec<String>>,
    /// Default values from CVA `defaultVariants`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub declared_prop_defaults: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Representative composition captured from a real call site (compound
    /// components); the dashboard replays it as the default preview.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub example_tree: Option<ExampleNode>,
}

/// Dashboard-relevant slice of `.dslinter.json` embedded in each report.
#[derive(Debug, Clone, Serialize, Default)]
pub struct ReportConfig {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hidden_components: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hidden_paths: Vec<String>,
}

/// Agent/MCP-friendly slice of `.dslinter.json` embedded in each report.
#[derive(Debug, Clone, Serialize, Default)]
pub struct ConfigSnapshot {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub deprecated_components: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub known_tokens: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub include_dirs: Vec<String>,
}

impl ConfigSnapshot {
    fn is_empty(&self) -> bool {
        self.deprecated_components.is_empty()
            && self.known_tokens.is_empty()
            && self.include_dirs.is_empty()
    }
}

pub fn utc_rfc3339_now() -> String {
    time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_else(|_| "1970-01-01T00:00:00Z".to_string())
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceReport {
    pub schema_version: u32,
    pub generated_at: String,
    pub root: PathBuf,
    /// Canonical component catalog. Legacy name-based summaries remain available.
    pub components: Vec<CatalogComponent>,
    pub files: Vec<FileScan>,
    pub findings: Vec<LintFinding>,
    pub duplicate_components: Vec<DuplicateComponent>,
    pub usage_by_component: Vec<UsageSummary>,
    pub scores: GovernanceScores,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub playgrounds: Vec<PlaygroundSpec>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub css_tokens: Option<CssTokenSummary>,
    /// Hardcoded colors, arbitrary Tailwind values, and inline styles ranked by use count.
    #[serde(default, skip_serializing_if = "TokenCandidateSummary::is_empty")]
    pub token_candidates: TokenCandidateSummary,
    #[serde(default, skip_serializing_if = "ReportConfig::is_empty")]
    pub config: ReportConfig,
    #[serde(default, skip_serializing_if = "ConfigSnapshot::is_empty")]
    pub config_snapshot: ConfigSnapshot,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExampleSource {
    pub path: String,
    pub line: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct CatalogComponent {
    pub id: String,
    pub name: String,
    pub framework: String,
    pub preview: PlaygroundSpec,
    pub usages: Vec<UsageLocation>,
    /// Import bindings at the selected example's source site, resolved to catalog ids.
    pub bindings: BTreeMap<String, String>,
    pub dependencies: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub example_source: Option<ExampleSource>,
}

impl ReportConfig {
    fn is_empty(&self) -> bool {
        self.hidden_components.is_empty() && self.hidden_paths.is_empty()
    }
}
