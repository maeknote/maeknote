import React from 'react'
import { Copy, Trash2, FileText, FolderOpen } from 'lucide-react'
import {
  Button,
  Header,
  MenuItem,
  MenuSeparator,
  PanelIcon
} from '@renderer/shared/components'
import { SectionCard } from '../components/SectionCard'

export function ComponentSection(): React.ReactNode {
  const noop = (): void => {}

  return (
    <SectionCard title="Components" description="Shared UI components with all variants and states">
      <div className="flex flex-col gap-8">
        {/* Button */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Button</h3>
          <div className="flex flex-col gap-4">
            {/* Variants */}
            <div>
              <p className="text-xs text-muted-text mb-2">Variants</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="default">Default</Button>
                <Button variant="destructive">Destructive</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="link">Link</Button>
              </div>
            </div>
            {/* Sizes */}
            <div>
              <p className="text-xs text-muted-text mb-2">Sizes</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm">Small</Button>
                <Button size="default">Default</Button>
                <Button size="lg">Large</Button>
                <Button size="icon">
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {/* Disabled */}
            <div>
              <p className="text-xs text-muted-text mb-2">Disabled</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled>Disabled</Button>
                <Button variant="outline" disabled>
                  Disabled Outline
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* MenuItem */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">MenuItem & MenuSeparator</h3>
          <div className="w-64 rounded-xl border border-black/[0.06] bg-white p-1.5">
            <MenuItem
              icon={<Copy className="w-4 h-4" />}
              label="Copy"
              shortcut="⌘C"
              onClick={noop}
            />
            <MenuItem
              icon={<FileText className="w-4 h-4" />}
              label="Selected Item"
              selected
              onClick={noop}
            />
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 className="w-4 h-4" />}
              label="Delete"
              destructive
              onClick={noop}
            />
            <MenuItem icon={<FolderOpen className="w-4 h-4" />} label="Disabled Item" disabled />
          </div>
        </div>

        {/* PanelIcon */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">PanelIcon</h3>
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex flex-col items-center gap-1">
              <PanelIcon side="left" isExpanded={true} size={24} />
              <span className="text-[10px] text-muted-text">left / expanded</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <PanelIcon side="left" isExpanded={false} size={24} />
              <span className="text-[10px] text-muted-text">left / collapsed</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <PanelIcon side="right" isExpanded={true} size={24} />
              <span className="text-[10px] text-muted-text">right / expanded</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <PanelIcon side="right" isExpanded={false} size={24} />
              <span className="text-[10px] text-muted-text">right / collapsed</span>
            </div>
          </div>
        </div>

        {/* Header */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Header</h3>
          <div className="rounded-xl border border-black/[0.06] overflow-hidden">
            <Header>
              <span className="text-sm font-medium">Sample Header</span>
              <span className="text-xs text-muted-text">Right content</span>
            </Header>
          </div>
        </div>
      </div>
    </SectionCard>
  )
}
