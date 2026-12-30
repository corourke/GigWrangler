import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Edit2, Trash2, Copy, Loader2, CreditCard, ExternalLink, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { Button } from './ui/button';
import GigSection from './gig/view/GigSection';
import { RecordField } from './layout/RecordField';
import { Badge } from './ui/badge';
import { Alert, AlertDescription } from './ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import AppHeader from './AppHeader';
import { PageHeader } from './layout/PageHeader';
import AttachmentManager from './AttachmentManager';
import { Organization, User, UserRole } from '../utils/supabase/types';
import { canManage } from '../utils/permissions';
import ActivityFeed from './ActivityFeed';
import { ASSET_STATUS_CONFIG } from '../utils/supabase/constants';
import { KindPill } from './equipment/ItemsTable';
import { recordKind } from '../utils/equipmentItems';
import { useAssetDetailData } from './asset/useAssetDetailData';
import { WRITE_OFF_LOCKED_MESSAGE, DISPOSAL_LOCKED_MESSAGE } from '../utils/writeOffMessages';
import { formatDateOnly } from '../utils/dateOnly';

interface AssetDetailScreenProps {
  organization: Organization;
  user: User;
  userRole?: UserRole;
  assetId: string;
  onBack: () => void;
  /** Back to the item this unit or lot belongs to (#182). */
  onBackToItem?: (itemId: string) => void;
  onEdit: (assetId: string) => void;
  onSwitchOrganization: () => void;
  onEditProfile?: () => void;
  onLogout: () => void;
  onNavigateToPurchases?: (purchaseId?: string) => void;
}

const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

export default function AssetDetailScreen({
  organization,
  user,
  userRole,
  assetId,
  onBack,
  onBackToItem,
  onEdit,
  onSwitchOrganization,
  onEditProfile,
  onLogout,
  onNavigateToPurchases,
}: AssetDetailScreenProps) {
  const [undoing, setUndoing] = useState(false);
  const {
    asset,
    isLoading,
    error: loadError,
    reload: loadAsset,
    activity: assetActivity,
    inventoryTracking,
    isLoadingHistory,
    lockedYears,
    undoWriteOff,
    duplicateAsset,
    deleteAsset,
  } = useAssetDetailData(assetId, organization.id, { canUndoWriteOff: canManage(userRole) });
  // A Missing record (#242): Undo right here, unless its tax year is filed.
  // A record disposed of from its page (dispose_pieces sets status_before_write_off) can be undone the same way.
  const isDisposal = asset?.status === 'Disposed' && !!asset?.status_before_write_off;
  const isMissing = (asset?.status === 'Missing' || isDisposal) && canManage(userRole);
  const writeOffYear = asset?.retired_on ? Number(String(asset.retired_on).slice(0, 4)) : null;
  const undoLocked = writeOffYear != null && lockedYears.has(writeOffYear);

  const handleUndoWriteOff = async () => {
    setUndoing(true);
    try {
      const back = await undoWriteOff();
      toast.success(isDisposal ? 'Disposal undone' : 'Write-off undone');
      // Pieces split off a lot go back into it: this record is gone, so go to the item.
      // Otherwise the hook reloads this record.
      if (back && back !== assetId && asset?.equipment_item_id && onBackToItem) onBackToItem(asset.equipment_item_id);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : isDisposal ? 'Could not undo the disposal' : 'Could not undo the write-off');
    } finally {
      setUndoing(false);
    }
  };

  const handleDuplicate = async () => {
    try {
      await duplicateAsset();
      toast.success('Asset duplicated successfully');
      onBack(); // Go back to list, where the new asset will appear
    } catch (error: any) {
      console.error('Error duplicating asset:', error);
      toast.error(error.message || 'Failed to duplicate asset');
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Are you sure you want to delete "${asset?.manufacturer_model}"?`)) return;

    try {
      await deleteAsset();
      toast.success('Asset deleted successfully');
      onBack();
    } catch (error: any) {
      console.error('Error deleting asset:', error);
      toast.error(error.message || 'Failed to delete asset');
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-sky-500" />
      </div>
    );
  }

  if (loadError || !asset) {
    return (
      <div className="min-h-screen bg-gray-50">
        <AppHeader
          organization={organization}
          user={user}
          userRole={userRole}
          currentRoute="asset-list"
          onSwitchOrganization={onSwitchOrganization}
          onEditProfile={onEditProfile}
          onLogout={onLogout}
        />
        <PageHeader back={{ label: 'Back to Items', onClick: onBack }} title="Equipment" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <Alert variant="destructive">
            <AlertDescription>{loadError || 'Asset not found.'}</AlertDescription>
          </Alert>
          <Button variant="outline" onClick={loadAsset} className="mt-4">
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <AppHeader
        organization={organization}
        user={user}
        userRole={userRole}
        currentRoute="asset-list"
        onSwitchOrganization={onSwitchOrganization}
        onEditProfile={onEditProfile}
        onLogout={onLogout}
      />

      <PageHeader
        back={asset.equipment_item_id && onBackToItem
          ? { label: `Back to ${asset.manufacturer_model}`, onClick: () => onBackToItem(asset.equipment_item_id) }
          : { label: 'Back to Items', onClick: onBack }}
        title={asset.manufacturer_model}
        badge={
          <>
            <KindPill kind={recordKind(asset)} />
            {recordKind(asset) === 'lot' && <span className="text-sm text-gray-600">{`Lot of ${asset.quantity ?? 1}`}</span>}
            {asset.category && <Badge variant="secondary">{asset.category}</Badge>}
            {asset.type && (
              <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200">
                {asset.type}
              </Badge>
            )}
            {asset.status && (
              <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${ASSET_STATUS_CONFIG[asset.status as keyof typeof ASSET_STATUS_CONFIG]?.color ?? 'bg-gray-100 text-gray-700 border-gray-300'}`}>
                {asset.status}
              </span>
            )}
          </>
        }
        actions={
          <>
            {isMissing && (
              <Button variant="outline" onClick={handleUndoWriteOff} disabled={undoing || undoLocked}>
                <Undo2 className="w-4 h-4 mr-2" />
                {isDisposal ? 'Undo disposal' : 'Undo write-off'}
              </Button>
            )}
            {canManage(userRole) && (
              <Button
                variant="outline"
                onClick={() => onEdit(assetId)}
              >
                <Edit2 className="w-4 h-4 mr-2" />
                Edit
              </Button>
            )}
            {canManage(userRole) && (
              <Button
                variant="outline"
                onClick={handleDuplicate}
              >
                <Copy className="w-4 h-4 mr-2" />
                Duplicate
              </Button>
            )}
            {userRole === 'Admin' && (
              <Button
                variant="outline"
                onClick={handleDelete}
                className="text-red-600 hover:text-red-700 border-red-200 hover:bg-red-50"
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Delete
              </Button>
            )}
          </>
        }
      />

      {isMissing && undoLocked && (
        <p className="px-6 pt-2 text-sm text-amber-700">{isDisposal ? DISPOSAL_LOCKED_MESSAGE : WRITE_OFF_LOCKED_MESSAGE}</p>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* Left: what it is (every field, an empty one as a dash) */}
          <div className="lg:col-span-2 space-y-4">
            <GigSection title="Details">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                <RecordField label="Manufacturer & model">{asset.manufacturer_model}</RecordField>
                <RecordField label="Serial number">{asset.serial_number && <span className="font-mono">{asset.serial_number}</span>}</RecordField>
                <RecordField label="Inventory tag ID">{asset.tag_number && <span className="font-mono">{asset.tag_number}</span>}</RecordField>
                <RecordField label="Retired on">{asset.retired_on ? formatDateOnly(asset.retired_on, 'PPP') : null}</RecordField>
                <div className="md:col-span-2">
                  <RecordField label="Notes">
                    {asset.description && <div className="prose prose-sm max-w-none font-normal text-gray-600"><ReactMarkdown>{asset.description}</ReactMarkdown></div>}
                  </RecordField>
                </div>
                {asset.purchase_id && (
                  <div className="md:col-span-2">
                    <AttachmentManager
                      organizationId={organization.id}
                      entityType="purchase"
                      entityId={asset.purchase_id}
                      title="Purchase Invoice / Receipt"
                      allowUpload={false}
                    />
                  </div>
                )}
              </div>
            </GigSection>

            {assetId && (
              <AttachmentManager
                organizationId={organization.id}
                entityType="asset"
                entityId={assetId}
                title="Asset Attachments"
                allowUpload={canManage(userRole)}
              />
            )}
          </div>

          {/* Right: what it cost and is worth (fixed rows) */}
          <GigSection title="Financial">
            {asset.purchase_id && onNavigateToPurchases && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onNavigateToPurchases(asset.purchase_id)}
                className="w-full text-sky-600 border-sky-200 hover:bg-sky-50"
              >
                <CreditCard className="w-4 h-4 mr-2" />
                View Purchase Record
                <ExternalLink className="w-3 h-3 ml-2 opacity-50" />
              </Button>
            )}
            <div className="space-y-3">
              <RecordField label="Acquisition date">{asset.acquisition_date ? formatDateOnly(asset.acquisition_date, 'PPP') : null}</RecordField>
              <RecordField label="Vendor">{asset.vendor}</RecordField>
              <RecordField label="Quantity">{asset.quantity || 1}</RecordField>
              <RecordField label="Item price">{asset.item_price ? money(asset.item_price) : null}</RecordField>
              <RecordField label="Item cost">{asset.item_cost ? money(asset.item_cost) : null}</RecordField>
              <RecordField label="Replacement value">{asset.replacement_value ? money(asset.replacement_value) : null}</RecordField>
              <RecordField label="Recovery period">{asset.recovery_period}</RecordField>
            </div>
          </GigSection>
        </div>

        {/* History Tables */}
        <div className="space-y-4 mt-4">
          {/* Asset Change History */}
          <GigSection title="Change History">
            <ActivityFeed entries={assetActivity} isLoading={isLoadingHistory} />
          </GigSection>

          {/* Inventory Tracking */}
          <GigSection
            title="Inventory Tracking"
            summary={inventoryTracking.length > 10 ? `last 10 of ${inventoryTracking.length}` : undefined}
          >
            {isLoadingHistory ? (
              <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading...
              </div>
            ) : inventoryTracking.length === 0 ? (
              <p className="text-sm text-gray-400 py-2">No inventory scans recorded yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Gig</TableHead>
                    <TableHead>Kit</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Scanned By</TableHead>
                    <TableHead>Scanned At</TableHead>
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inventoryTracking.slice(0, 10).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.gig?.title ?? '—'}</TableCell>
                      <TableCell>{row.kit?.name ?? '—'}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium bg-sky-100 text-sky-800 border-sky-300">
                          {row.status}
                        </span>
                      </TableCell>
                      <TableCell>
                        {row.scanned_by_user
                          ? `${row.scanned_by_user.first_name} ${row.scanned_by_user.last_name}`.trim()
                          : '—'}
                      </TableCell>
                      <TableCell className="text-gray-500 text-xs">
                        {format(new Date(row.scanned_at), 'PPp')}
                      </TableCell>
                      <TableCell className="text-gray-500 text-xs max-w-[160px] truncate">
                        {row.notes ?? '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </GigSection>
        </div>
      </div>
    </div>
  );
}
