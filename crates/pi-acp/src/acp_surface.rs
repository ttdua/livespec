//! Guards the `agent-client-protocol` version against missing stable types.

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{
        Cost, McpCapabilities, Notice, NoticeSeverity, SessionCapabilities,
        SessionCloseCapabilities, SessionResumeCapabilities, SessionUpdate, UsageUpdate,
    };

    #[test]
    fn acp_schema_exposes_required_types() {
        let notice = SessionUpdate::Notice(Notice::new(NoticeSeverity::Warning, "t"));
        let usage = SessionUpdate::UsageUpdate(UsageUpdate::new(1, 2).cost(Cost::new(0.1, "USD")));
        let caps = SessionCapabilities::new()
            .resume(SessionResumeCapabilities::new())
            .close(SessionCloseCapabilities::new());
        let mut mcp = McpCapabilities::default();
        mcp.http = true;
        assert!(serde_json::to_value(&notice).is_ok());
        assert!(serde_json::to_value(&usage).is_ok());
        assert_eq!(
            serde_json::to_value(&caps).unwrap()["resume"],
            serde_json::json!({})
        );
        assert!(mcp.http);
    }
}
