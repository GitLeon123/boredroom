//! Pure-Rust Macro Recorder, Safe Automation Scripting DSL, Starter Macros, and Inbox Rules Engine
//! for the Boredroom office suite.
//!
//! Compiles cleanly to both native `x86_64` and `wasm32-unknown-unknown` with zero JS dependencies.

pub mod actions;
pub mod library;
pub mod recorder;
pub mod rules;
pub mod script;

pub use actions::{MacroAction, MacroTargetApp, TextAlign, ToastLevel};
pub use library::{builtin_starter_macros, StarterMacro};
pub use recorder::MacroRecorder;
pub use rules::{
    EmailContext, InboxRule, InboxRuleEngine, RuleAction, RuleCondition, RuleEvaluationResult,
    RuleField, RuleMatchMode, RuleOperator,
};
pub use script::{
    parse_script, run_script, ScriptAst, ScriptEngine, ScriptError, ScriptRunResult, ScriptValue,
    TraceEntry,
};
