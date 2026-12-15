<?php
require dirname(__DIR__) . '/inc/bootstrap.php';
$_SESSION = [];
session_destroy();
header('Location: ' . BASE_URL . '/admin/index.php');
