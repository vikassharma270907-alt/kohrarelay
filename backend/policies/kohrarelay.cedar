@id("permit-agent-readonly-tools")
permit(
    principal == Agent::"kohrarelay-planner",
    action in [Action::"lookup_alternates", Action::"generate_voice_brief"],
    resource
) when {
    resource.trip_active == true
};

@id("permit-passenger-notify-amber-red")
permit(
    principal == Agent::"kohrarelay-planner",
    action == Action::"notify_passenger",
    resource
) when {
    (context.risk_state == "AMBER" || context.risk_state == "RED") &&
    resource.trip_active == true
};

@id("permit-family-relay-red-escalation")
permit(
    principal == Agent::"kohrarelay-planner",
    action == Action::"escalate_family_relay",
    resource
) when {
    context.risk_state == "RED" &&
    resource.trip_active == true &&
    (context.passenger_ack_timed_out == true || resource.family_auto_notify == true)
};

@id("permit-pnr-share-active-trip")
permit(
    principal == Agent::"kohrarelay-planner",
    action == Action::"share_pnr_details",
    resource
) when {
    resource.trip_active == true
};

@id("forbid-autonomous-ticket-mutation")
forbid(
    principal == Agent::"kohrarelay-planner",
    action in [Action::"cancel_ticket", Action::"book_paid_ticket"],
    resource
);

@id("forbid-pnr-share-in-green-quiet-mode")
forbid(
    principal,
    action == Action::"share_pnr_details",
    resource
) when {
    context.risk_state == "GREEN" && resource.privacy_quiet_mode == true
};
