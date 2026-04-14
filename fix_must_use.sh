awk '
/pub fn set_sse_tx/ {
    # Delete the line before it if it contains #[must_use]
    if (prev ~ /must_use/) {
        prev = ""
    }
}
{
    if (prev != "") {
        print prev
    }
    prev = $0
}
END {
    if (prev != "") {
        print prev
    }
}' rust/crates/runtime/src/conversation.rs > tmp.rs && mv tmp.rs rust/crates/runtime/src/conversation.rs
