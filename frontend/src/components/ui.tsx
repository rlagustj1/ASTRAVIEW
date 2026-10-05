/** HeroUI 컴포넌트를 이 앱에서 반복해 쓰는 형태로 묶은 것들. */

import { Alert, AlertDialog, Button, buttonVariants, type ButtonProps } from '@heroui/react'
import type { ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

type ButtonLook = Pick<ButtonProps, 'variant' | 'size' | 'fullWidth'>

/** 버튼 모양의 라우터 링크. */
export function ButtonLink({ variant, size, fullWidth, className = '', ...props }: LinkProps & ButtonLook) {
  return <Link {...props} className={`${buttonVariants({ variant, size, fullWidth })} ${className}`} />
}

/** 안내·경고·오류 문구. */
export function Notice({
  status,
  title,
  children,
  className,
}: {
  status: 'warning' | 'danger' | 'default' | 'accent'
  title?: string
  children?: ReactNode
  className?: string
}) {
  return (
    <Alert status={status} className={className} role={status === 'danger' ? 'alert' : undefined}>
      <Alert.Indicator />
      <Alert.Content>
        {title && <Alert.Title>{title}</Alert.Title>}
        {children && <Alert.Description>{children}</Alert.Description>}
      </Alert.Content>
    </Alert>
  )
}

/** 되돌릴 수 없는 동작 전에 묻는 확인 창. */
export function ConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  children,
  confirmLabel,
  onConfirm,
  danger = false,
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  danger?: boolean
}) {
  return (
    <AlertDialog>
      <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-md">
            <AlertDialog.Header>
              <AlertDialog.Icon status={danger ? 'danger' : 'warning'} />
              <AlertDialog.Heading>{title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="leading-relaxed">{children}</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                취소
              </Button>
              <Button slot="close" variant={danger ? 'danger' : 'primary'} onPress={onConfirm}>
                {confirmLabel}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  )
}
