import { BranchModal } from "@/components/modals/BranchModal";
import { InteractiveRebaseModal } from "@/components/modals/InteractiveRebaseModal";
import { ResetConfirmModal } from "@/components/modals/ResetConfirmModal";
import { StashCreateModal, StashPreviewModal } from "@/components/modals/StashModal";
import { TagModal } from "@/components/modals/TagModal";
import { UpstreamModal } from "@/components/modals/UpstreamModal";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";

export function ModalHost() {
  const { activeModal, setActiveModal } = useUiStore();
  const { activeRepoPath } = useRepoStore();

  if (!activeModal || !activeRepoPath) return null;

  const close = () => setActiveModal(null);

  switch (activeModal.type) {
    case "branch-create":
      return (
        <BranchModal
          repoPath={activeRepoPath}
          mode="create"
          startPoint={activeModal.startPoint}
          onClose={close}
        />
      );
    case "branch-rename":
      return (
        <BranchModal
          repoPath={activeRepoPath}
          mode="rename"
          oldName={activeModal.oldName}
          onClose={close}
        />
      );
    case "branch-upstream":
      return (
        <UpstreamModal
          key={activeModal.branchName}
          repoPath={activeRepoPath}
          branchName={activeModal.branchName}
          onClose={close}
        />
      );
    case "tag-create":
      return (
        <TagModal
          repoPath={activeRepoPath}
          targetOid={activeModal.targetOid}
          onClose={close}
        />
      );
    case "stash-create":
      return <StashCreateModal repoPath={activeRepoPath} onClose={close} />;
    case "stash-preview":
      return (
        <StashPreviewModal
          repoPath={activeRepoPath}
          index={activeModal.index}
          message={activeModal.message}
          onClose={close}
        />
      );
    case "reset-confirm":
      return (
        <ResetConfirmModal
          repoPath={activeRepoPath}
          oid={activeModal.oid}
          shortOid={activeModal.shortOid}
          summary={activeModal.summary}
          onClose={close}
        />
      );
    case "interactive-rebase":
      return (
        <InteractiveRebaseModal
          repoPath={activeRepoPath}
          baseOid={activeModal.baseOid}
          baseShortOid={activeModal.baseShortOid}
          onClose={close}
        />
      );
  }
}
